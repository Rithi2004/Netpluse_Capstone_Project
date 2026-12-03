import { FormEvent, useEffect, useState } from "react";

type DeviceStatus = "online" | "offline";
type DeviceType = "router" | "switch" | "server";

type Device = {
  device_id: string;
  name: string;
  device_type: DeviceType;
  ip_address: string;
  status: DeviceStatus;
};

type DeviceSummary = {
  total_devices: number;
  online_count: number;
  offline_count: number;
  device_types: DeviceType[];
};

type DeviceDraft = Omit<Device, "status"> & { status: DeviceStatus };

const emptyDraft: DeviceDraft = {
  device_id: "",
  name: "",
  device_type: "router",
  ip_address: "",
  status: "online",
};

function isDevice(value: unknown): value is Device {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const device = value as Record<string, unknown>;
  return (
    typeof device.device_id === "string" &&
    typeof device.name === "string" &&
    (device.device_type === "router" ||
      device.device_type === "switch" ||
      device.device_type === "server") &&
    typeof device.ip_address === "string" &&
    (device.status === "online" || device.status === "offline")
  );
}

function isDeviceSummary(value: unknown): value is DeviceSummary {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const summary = value as Record<string, unknown>;
  return (
    typeof summary.total_devices === "number" &&
    typeof summary.online_count === "number" &&
    typeof summary.offline_count === "number" &&
    Array.isArray(summary.device_types)
  );
}

async function responseError(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (typeof body === "object" && body !== null && "detail" in body) {
      const detail = body.detail;
      if (typeof detail === "string") {
        return detail;
      }
      if (Array.isArray(detail)) {
        return detail
          .map((item) =>
            typeof item === "object" && item !== null && "msg" in item
              ? String(item.msg)
              : "Invalid field",
          )
          .join(" ");
      }
    }
  } catch {
    return `Request failed with HTTP ${response.status}.`;
  }
  return `Request failed with HTTP ${response.status}.`;
}

function App() {
  const [devices, setDevices] = useState<Device[]>([]);
  const [summary, setSummary] = useState<DeviceSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | DeviceStatus>("all");
  const [typeFilter, setTypeFilter] = useState<"all" | DeviceType>("all");
  const [draft, setDraft] = useState<DeviceDraft>(emptyDraft);
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (!isFormOpen) {
      return;
    }

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape" && !submitting) {
        setIsFormOpen(false);
      }
    }

    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [isFormOpen, submitting]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadDashboard() {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (search.trim()) params.set("search", search.trim());
        if (statusFilter !== "all") params.set("status", statusFilter);
        if (typeFilter !== "all") params.set("device_type", typeFilter);
        const query = params.size > 0 ? `?${params.toString()}` : "";

        const [deviceResponse, summaryResponse] = await Promise.all([
          fetch(`/devices${query}`, { signal: controller.signal }),
          fetch("/devices/summary", { signal: controller.signal }),
        ]);
        if (!deviceResponse.ok) {
          throw new Error(`Device service returned HTTP ${deviceResponse.status}`);
        }
        if (!summaryResponse.ok) {
          throw new Error(`Summary service returned HTTP ${summaryResponse.status}`);
        }

        const [devicePayload, summaryPayload]: [unknown, unknown] =
          await Promise.all([deviceResponse.json(), summaryResponse.json()]);
        if (!Array.isArray(devicePayload) || !devicePayload.every(isDevice)) {
          throw new Error("Device service returned an unexpected response.");
        }
        if (!isDeviceSummary(summaryPayload)) {
          throw new Error("Summary service returned an unexpected response.");
        }

        setDevices(devicePayload);
        setSummary(summaryPayload);
      } catch (reason) {
        if (reason instanceof Error && reason.name !== "AbortError") {
          setError(reason.message || "Unable to load devices.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void loadDashboard();
    return () => controller.abort();
  }, [search, statusFilter, typeFilter, refreshKey]);

  async function registerDevice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setSuccess(null);

    const requestBody = {
      ...draft,
      device_id: draft.device_id.trim(),
      name: draft.name.trim(),
      ip_address: draft.ip_address.trim(),
    };
    if (!requestBody.device_id || !requestBody.name) {
      setFormError("Device ID and device name are required.");
      return;
    }

    setSubmitting(true);

    try {
      const response = await fetch("/devices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
      });
      if (!response.ok) {
        setFormError(await responseError(response));
        return;
      }

      const responseBody: unknown = await response.json();
      if (!isDevice(responseBody)) {
        throw new Error("Device service returned an unexpected response.");
      }

      setSuccess(`Device “${responseBody.name}” was registered.`);
      setDraft(emptyDraft);
      setIsFormOpen(false);
      setSearch("");
      setStatusFilter("all");
      setTypeFilter("all");
      setRefreshKey((key) => key + 1);
    } catch (reason) {
      if (reason instanceof Error) {
        setFormError(
          reason instanceof TypeError
            ? "Unable to reach the NetPulse API. Check the connection and try again."
            : reason.message || "Unable to register the device.",
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  function openRegistrationForm() {
    setDraft(emptyDraft);
    setFormError(null);
    setSuccess(null);
    setIsFormOpen(true);
  }

  function clearFilters() {
    setSearch("");
    setStatusFilter("all");
    setTypeFilter("all");
  }

  return (
    <main className="page-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="NetPulse home">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 32 32" fill="none">
              <path d="M4 17h6l3-9 6 17 3-8h6" />
            </svg>
          </span>
          <span>NetPulse</span>
        </a>
        <div className="system-status">
          <span className="live-dot" aria-hidden="true" />
          Network overview
        </div>
      </header>

      <section className="dashboard" aria-labelledby="page-title">
        <div className="page-heading">
          <div>
            <p className="eyebrow">OVERVIEW</p>
            <h1 id="page-title">Network dashboard</h1>
            <p className="subtitle">Monitor your connected infrastructure at a glance.</p>
          </div>
          <div className="updated-label">
            <span className="updated-dot" aria-hidden="true" />
            Live inventory
          </div>
        </div>
        <div className="dashboard-actions">
          <button className="primary-button add-device-button" type="button" onClick={openRegistrationForm}>
            <span aria-hidden="true">+</span>
            Add Device
          </button>
        </div>
        {success && <p className="form-feedback form-success" role="status">{success}</p>}

        {error ? (
          <div className="message error-message" role="alert">
            <strong>Couldn’t load the device inventory.</strong>
            <span>{error}. Check that the NetPulse API is running, then refresh.</span>
          </div>
        ) : (
          <>
            <section className="summary-grid" aria-label="Device summary">
              <SummaryCard
                label="Total Devices"
                value={summary?.total_devices ?? 0}
                icon="grid"
                tone="violet"
                loading={loading || summary === null}
              />
              <SummaryCard
                label="Online Devices"
                value={summary?.online_count ?? 0}
                icon="pulse"
                tone="green"
                loading={loading || summary === null}
              />
              <SummaryCard
                label="Offline Devices"
                value={summary?.offline_count ?? 0}
                icon="offline"
                tone="amber"
                loading={loading || summary === null}
              />
            </section>

            <section className="inventory-card" aria-labelledby="inventory-title">
              <div className="inventory-heading">
                <div>
                  <h2 id="inventory-title">Device inventory</h2>
                  <p>Search and filter registered devices</p>
                </div>
                <span className="record-count">
                  {loading ? "Loading" : `${devices.length} records`}
                </span>
              </div>

              <div className="filter-bar">
                <label className="search-field">
                  <span className="sr-only">Search devices</span>
                  <input
                    type="search"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search ID, name or IP address"
                  />
                </label>
                <label>
                  <span className="sr-only">Filter by status</span>
                  <select
                    value={statusFilter}
                    onChange={(event) =>
                      setStatusFilter(event.target.value as "all" | DeviceStatus)
                    }
                  >
                    <option value="all">All statuses</option>
                    <option value="online">Online</option>
                    <option value="offline">Offline</option>
                  </select>
                </label>
                <label>
                  <span className="sr-only">Filter by device type</span>
                  <select
                    value={typeFilter}
                    onChange={(event) =>
                      setTypeFilter(event.target.value as "all" | DeviceType)
                    }
                  >
                    <option value="all">All types</option>
                    <option value="router">Router</option>
                    <option value="switch">Switch</option>
                    <option value="server">Server</option>
                  </select>
                </label>
              </div>
              <div className="filter-actions">
                <button
                  className="secondary-button"
                  type="button"
                  onClick={clearFilters}
                  disabled={!search && statusFilter === "all" && typeFilter === "all"}
                >
                  Clear Filters
                </button>
              </div>

              {loading ? (
                <div className="message loading-message" role="status" aria-live="polite">
                  <span className="spinner" aria-hidden="true" />
                  Loading device inventory…
                </div>
              ) : devices.length === 0 ? (
                <div className="message empty-message" role="status">
                  <span className="empty-icon" aria-hidden="true">⌁</span>
                  <strong>No matching devices</strong>
                  <span>Try changing your search or filters.</span>
                </div>
              ) : (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Device</th>
                        <th scope="col">Device ID</th>
                        <th scope="col">Type</th>
                        <th scope="col">IP address</th>
                        <th scope="col">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {devices.map((device) => (
                        <tr key={device.device_id}>
                          <td>
                            <span className={`device-icon ${device.device_type}`} aria-hidden="true">
                              {device.device_type === "router"
                                ? "↗"
                                : device.device_type === "switch"
                                  ? "⇄"
                                  : "▤"}
                            </span>
                            <span className="device-name">{device.name}</span>
                          </td>
                          <td className="device-id">{device.device_id}</td>
                          <td><span className="type-label">{device.device_type}</span></td>
                          <td className="ip-address">{device.ip_address}</td>
                          <td>
                            <span className={`status-badge ${device.status}`}>
                              <span className="status-dot" aria-hidden="true" />
                              {device.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
        <footer className="footer">NetPulse <span>·</span> Network monitoring</footer>
      </section>
      {isFormOpen && (
        <div
          className="registration-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !submitting) {
              setIsFormOpen(false);
            }
          }}
        >
          <section
            className="registration-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-device-title"
          >
            <div className="registration-heading">
              <div>
                <p className="eyebrow">INVENTORY</p>
                <h2 id="add-device-title">Add Device</h2>
                <p>Register a device in your network inventory.</p>
              </div>
              <button
                className="icon-button"
                type="button"
                aria-label="Close registration form"
                onClick={() => setIsFormOpen(false)}
                disabled={submitting}
              >
                ×
              </button>
            </div>
            <form className="device-form" onSubmit={registerDevice}>
              <label>
                Device ID
                <input
                  required
                  value={draft.device_id}
                  onChange={(event) => setDraft({ ...draft, device_id: event.target.value })}
                  placeholder="e.g. router-west-01"
                  autoComplete="off"
                  autoFocus
                />
              </label>
              <label>
                Device name
                <input
                  required
                  value={draft.name}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                  placeholder="e.g. West office router"
                />
              </label>
              <label>
                Device type
                <select
                  value={draft.device_type}
                  onChange={(event) =>
                    setDraft({ ...draft, device_type: event.target.value as DeviceType })
                  }
                >
                  <option value="router">Router</option>
                  <option value="switch">Switch</option>
                  <option value="server">Server</option>
                </select>
              </label>
              <label>
                IPv4 address
                <input
                  required
                  type="text"
                  inputMode="decimal"
                  pattern="^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])$"
                  title="Enter a valid IPv4 address, such as 192.168.1.10."
                  value={draft.ip_address}
                  onChange={(event) => setDraft({ ...draft, ip_address: event.target.value })}
                  placeholder="192.168.1.10"
                />
              </label>
              <label>
                Initial status
                <select
                  value={draft.status}
                  onChange={(event) =>
                    setDraft({ ...draft, status: event.target.value as DeviceStatus })
                  }
                >
                  <option value="online">Online</option>
                  <option value="offline">Offline</option>
                </select>
              </label>
              {formError && <p className="form-feedback form-error" role="alert">{formError}</p>}
              <div className="registration-actions">
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  disabled={submitting}
                >
                  Cancel
                </button>
                <button className="primary-button" type="submit" disabled={submitting}>
                  {submitting ? "Adding device…" : "Add Device"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}

function SummaryCard({
  label,
  value,
  icon,
  tone,
  loading,
}: {
  label: string;
  value: number;
  icon: "grid" | "pulse" | "offline";
  tone: "violet" | "green" | "amber";
  loading: boolean;
}) {
  return (
    <article className="summary-card">
      <div className={`summary-icon ${tone}`} aria-hidden="true">
        {icon === "grid" ? "▦" : icon === "pulse" ? "⌁" : "◷"}
      </div>
      <div className="summary-copy">
        <p>{label}</p>
        <strong aria-live="polite">{loading ? "—" : value}</strong>
      </div>
      <span className={`summary-accent ${tone}`} aria-hidden="true" />
    </article>
  );
}

export default App;
