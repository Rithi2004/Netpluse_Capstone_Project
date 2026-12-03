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

type DeviceAlertCount = {
  device_id: string;
  name: string;
  alert_count: number;
};

type LatestAlert = {
  alert_id: number;
  device_id: string;
  message: string;
  timestamp: string;
};

type DeviceAnalytics = {
  total_devices: number;
  online_devices: number;
  offline_devices: number;
  device_type_counts: Record<DeviceType, number>;
  status_counts: Record<DeviceStatus, number>;
  device_type_status_counts: Record<DeviceType, Record<DeviceStatus, number>>;
  total_alerts: number;
  alert_counts_per_device: DeviceAlertCount[];
  repeated_alert_devices: DeviceAlertCount[];
  latest_alerts: LatestAlert[];
};

type DeviceDraft = Omit<Device, "status"> & { status: DeviceStatus };

const emptyDraft: DeviceDraft = {
  device_id: "",
  name: "",
  device_type: "router",
  ip_address: "",
  status: "online",
};

const deviceTypes: DeviceType[] = ["router", "switch", "server"];
const deviceStatuses: DeviceStatus[] = ["online", "offline"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isCountMap(value: unknown, keys: string[]): value is Record<string, number> {
  return isRecord(value) && keys.every((key) => typeof value[key] === "number");
}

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

function isDeviceAlertCount(value: unknown): value is DeviceAlertCount {
  if (!isRecord(value)) return false;
  return (
    typeof value.device_id === "string" &&
    typeof value.name === "string" &&
    typeof value.alert_count === "number"
  );
}

function isLatestAlert(value: unknown): value is LatestAlert {
  if (!isRecord(value)) return false;
  return (
    typeof value.alert_id === "number" &&
    typeof value.device_id === "string" &&
    typeof value.message === "string" &&
    typeof value.timestamp === "string"
  );
}

function isDeviceAnalytics(value: unknown): value is DeviceAnalytics {
  if (!isRecord(value)) return false;
  const groupedCounts = value.device_type_status_counts;
  return (
    typeof value.total_devices === "number" &&
    typeof value.online_devices === "number" &&
    typeof value.offline_devices === "number" &&
    isCountMap(value.device_type_counts, deviceTypes) &&
    isCountMap(value.status_counts, deviceStatuses) &&
    isRecord(groupedCounts) &&
    deviceTypes.every((deviceType) =>
      isCountMap(groupedCounts[deviceType], deviceStatuses),
    ) &&
    typeof value.total_alerts === "number" &&
    Array.isArray(value.alert_counts_per_device) &&
    value.alert_counts_per_device.every(isDeviceAlertCount) &&
    Array.isArray(value.repeated_alert_devices) &&
    value.repeated_alert_devices.every(isDeviceAlertCount) &&
    Array.isArray(value.latest_alerts) &&
    value.latest_alerts.every(isLatestAlert)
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
  const [analytics, setAnalytics] = useState<DeviceAnalytics | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(true);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);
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

        const deviceResponse = await fetch(`/devices${query}`, {
          signal: controller.signal,
        });
        if (!deviceResponse.ok) {
          throw new Error(`Device service returned HTTP ${deviceResponse.status}`);
        }

        const devicePayload: unknown = await deviceResponse.json();
        if (!Array.isArray(devicePayload) || !devicePayload.every(isDevice)) {
          throw new Error("Device service returned an unexpected response.");
        }

        setDevices(devicePayload);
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

  useEffect(() => {
    const controller = new AbortController();

    async function loadAnalytics() {
      setAnalyticsLoading(true);
      setAnalyticsError(null);
      try {
        const response = await fetch("/analytics/devices", {
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error(`Analytics service returned HTTP ${response.status}`);
        }

        const payload: unknown = await response.json();
        if (!isDeviceAnalytics(payload)) {
          throw new Error("Analytics service returned an unexpected response.");
        }

        setAnalytics(payload);
      } catch (reason) {
        if (reason instanceof Error && reason.name !== "AbortError") {
          setAnalyticsError(reason.message || "Unable to load device analytics.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setAnalyticsLoading(false);
        }
      }
    }

    void loadAnalytics();
    return () => controller.abort();
  }, [refreshKey]);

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
                value={analytics?.total_devices ?? null}
                icon="grid"
                tone="violet"
                loading={analyticsLoading}
              />
              <SummaryCard
                label="Online Devices"
                value={analytics?.online_devices ?? null}
                icon="pulse"
                tone="green"
                loading={analyticsLoading}
              />
              <SummaryCard
                label="Offline Devices"
                value={analytics?.offline_devices ?? null}
                icon="offline"
                tone="amber"
                loading={analyticsLoading}
              />
            </section>

            <div className="analytics-grid">
              <DeviceAnalyticsPanel
                analytics={analytics}
                loading={analyticsLoading}
                error={analyticsError}
              />
              <AlertAnalyticsPanel
                analytics={analytics}
                loading={analyticsLoading}
                error={analyticsError}
              />
            </div>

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
  value: number | null;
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
        <strong aria-live="polite">{loading || value === null ? "—" : value}</strong>
      </div>
      <span className={`summary-accent ${tone}`} aria-hidden="true" />
    </article>
  );
}

function DeviceAnalyticsPanel({
  analytics,
  loading,
  error,
}: {
  analytics: DeviceAnalytics | null;
  loading: boolean;
  error: string | null;
}) {
  const maxDeviceCount = analytics
    ? Math.max(
        1,
        ...deviceTypes.map(
          (deviceType) =>
            analytics.device_type_status_counts[deviceType].online +
            analytics.device_type_status_counts[deviceType].offline,
        ),
      )
    : 1;

  return (
    <section className="analytics-panel" aria-labelledby="device-analytics-title">
      <div className="analytics-panel-heading">
        <div>
          <p className="eyebrow">INVENTORY HEALTH</p>
          <h2 id="device-analytics-title">Device Analytics</h2>
        </div>
        {analytics && !loading && (
          <span className="record-count">{analytics.total_devices} devices</span>
        )}
      </div>
      {error ? (
        <div className="analytics-state analytics-error" role="alert">{error}</div>
      ) : loading || analytics === null ? (
        <div className="analytics-state" role="status" aria-live="polite">
          <span className="spinner" aria-hidden="true" /> Loading device analytics…
        </div>
      ) : analytics.total_devices === 0 ? (
        <div className="analytics-state" role="status">No devices to analyze.</div>
      ) : (
        <div className="device-chart">
          <div className="analytics-legend" aria-label="Device status legend">
            <span><i className="legend-dot online" />Online</span>
            <span><i className="legend-dot offline" />Offline</span>
          </div>
          {deviceTypes.map((deviceType) => {
            const counts = analytics.device_type_status_counts[deviceType];
            const label = deviceType[0].toUpperCase() + deviceType.slice(1);
            return (
              <div className="device-chart-row" key={deviceType}>
                <span className="device-chart-label">{label}</span>
                <div
                  className="device-chart-track"
                  role="img"
                  aria-label={`${label}: ${counts.online} online, ${counts.offline} offline`}
                >
                  <span
                    className="device-chart-segment online"
                    style={{ width: `${(counts.online / maxDeviceCount) * 100}%` }}
                  />
                  <span
                    className="device-chart-segment offline"
                    style={{ width: `${(counts.offline / maxDeviceCount) * 100}%` }}
                  />
                </div>
                <span className="device-chart-count">
                  {counts.online} online · {counts.offline} offline
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function AlertAnalyticsPanel({
  analytics,
  loading,
  error,
}: {
  analytics: DeviceAnalytics | null;
  loading: boolean;
  error: string | null;
}) {
  return (
    <section className="analytics-panel" aria-labelledby="alert-analytics-title">
      <div className="analytics-panel-heading">
        <div>
          <p className="eyebrow">EVENTS</p>
          <h2 id="alert-analytics-title">Alert Analytics</h2>
        </div>
      </div>
      {error ? (
        <div className="analytics-state analytics-error" role="alert">{error}</div>
      ) : loading || analytics === null ? (
        <div className="analytics-state" role="status" aria-live="polite">
          <span className="spinner" aria-hidden="true" /> Loading alert analytics…
        </div>
      ) : (
        <div className="alert-analytics-content">
          <div className="alert-metrics">
            <article className="alert-metric">
              <span>Total alerts</span>
              <strong>{analytics.total_alerts}</strong>
            </article>
            <article className="alert-metric">
              <span>Repeated-alert devices</span>
              <strong>{analytics.repeated_alert_devices.length}</strong>
            </article>
          </div>

          <section className="alert-subsection" aria-labelledby="repeated-alerts-title">
            <h3 id="repeated-alerts-title">Repeated alerts</h3>
            {analytics.repeated_alert_devices.length === 0 ? (
              <p className="analytics-empty-inline">No devices with repeated alerts.</p>
            ) : (
              <div className="table-scroll alert-table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Device</th>
                      <th scope="col">Device ID</th>
                      <th scope="col">Alerts</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.repeated_alert_devices.map((device) => (
                      <tr key={device.device_id}>
                        <td>{device.name}</td>
                        <td className="device-id">{device.device_id}</td>
                        <td>{device.alert_count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="alert-subsection latest-alerts" aria-labelledby="latest-alerts-title">
            <h3 id="latest-alerts-title">Latest alerts</h3>
            {analytics.latest_alerts.length === 0 ? (
              <p className="analytics-empty-inline">No alerts recorded yet.</p>
            ) : (
              <ul className="latest-alert-list">
                {analytics.latest_alerts.map((alert) => (
                  <li className="latest-alert-item" key={alert.alert_id}>
                    <div className="latest-alert-meta">
                      <span className="latest-alert-device">{alert.device_id}</span>
                      <time dateTime={alert.timestamp}>
                        {new Date(alert.timestamp).toLocaleString()}
                      </time>
                    </div>
                    <p>{alert.message}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </section>
  );
}

export default App;
