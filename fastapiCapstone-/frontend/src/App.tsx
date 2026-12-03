import { useEffect, useState } from "react";

type DeviceStatus = "online" | "offline";

type Device = {
  device_id: string;
  name: string;
  device_type: "router" | "switch" | "server";
  ip_address: string;
  status: DeviceStatus;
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

function App() {
  const [devices, setDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function loadDevices() {
      try {
        const response = await fetch("/devices", { signal: controller.signal });
        if (!response.ok) {
          throw new Error(`Device service returned HTTP ${response.status}`);
        }

        const payload: unknown = await response.json();
        if (!Array.isArray(payload) || !payload.every(isDevice)) {
          throw new Error("Device service returned an unexpected response.");
        }

        setDevices(payload);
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

    void loadDevices();
    return () => controller.abort();
  }, []);

  const onlineCount = devices.filter((device) => device.status === "online").length;
  const offlineCount = devices.filter((device) => device.status === "offline").length;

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
                value={devices.length}
                icon="grid"
                tone="violet"
                loading={loading}
              />
              <SummaryCard
                label="Online Devices"
                value={onlineCount}
                icon="pulse"
                tone="green"
                loading={loading}
              />
              <SummaryCard
                label="Offline Devices"
                value={offlineCount}
                icon="offline"
                tone="amber"
                loading={loading}
              />
            </section>

            <section className="inventory-card" aria-labelledby="inventory-title">
              <div className="inventory-heading">
                <div>
                  <h2 id="inventory-title">Device inventory</h2>
                  <p>All registered devices across your network</p>
                </div>
                <span className="record-count">
                  {loading ? "Loading" : `${devices.length} records`}
                </span>
              </div>

              {loading ? (
                <div className="message loading-message" role="status" aria-live="polite">
                  <span className="spinner" aria-hidden="true" />
                  Loading device inventory…
                </div>
              ) : devices.length === 0 ? (
                <div className="message empty-message" role="status">
                  <span className="empty-icon" aria-hidden="true">⌁</span>
                  <strong>No devices found</strong>
                  <span>Your registered devices will appear here.</span>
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
                              {device.device_type === "router" ? "↗" : device.device_type === "switch" ? "⇄" : "▤"}
                            </span>
                            <span className="device-name">{device.name}</span>
                          </td>
                          <td className="device-id">{device.device_id}</td>
                          <td>
                            <span className="type-label">{device.device_type}</span>
                          </td>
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
