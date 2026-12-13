import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { currentPushEndpoint, type PushState } from "../lib/push";
import { toast } from "../lib/store";
import { fullDateTime, relativeTime, useNow } from "../lib/time";
import type { PushSubscriptionInfo as Device } from "../lib/types";
import { ConfirmSheet } from "./Common";
import { IconAlert, IconBellOff, IconMonitor, IconPhone, IconRefresh, IconTrash } from "./Icons";
import "./notification-devices.css";

function deviceName(ua: string) {
  const platform = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" :
    /Android/.test(ua) ? "Android" : /Macintosh/.test(ua) ? "Mac" :
    /Windows/.test(ua) ? "Windows" : /CrOS/.test(ua) ? "Chromebook" : /Linux/.test(ua) ? "Linux" : "Device";
  const browser = /Edg(A|iOS)?\//.test(ua) ? "Edge" : /Firefox|FxiOS/.test(ua) ? "Firefox" :
    /SamsungBrowser/.test(ua) ? "Samsung Internet" : /OPR\//.test(ua) ? "Opera" :
    /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "";
  return browser ? platform + " · " + browser : platform;
}

type Props = { push: PushState | null; changing: boolean; onDisable: () => Promise<void> };

export function NotificationDevices({ push, changing, onDisable }: Props) {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [mine, setMine] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [confirm, setConfirm] = useState<Device | null>(null);
  const [busy, setBusy] = useState("");
  const [queued, setQueued] = useState("");
  const now = useNow();
  const refresh = () => setRevision(n => n + 1);
  const locked = !!busy || changing || loading;

  useEffect(() => {
    if (push === null) return;
    let alive = true;
    setLoading(true);
    setFailed(false);
    void Promise.all([api.listPushSubscriptions(), currentPushEndpoint()]).then(([result, endpoint]) => {
      if (!alive) return;
      setMine(endpoint);
      const list = result.subscriptions;
      setDevices(list.filter(d => d.endpoint === endpoint).concat(list.filter(d => d.endpoint !== endpoint)));
    }).catch(() => { if (alive) setFailed(true); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [push, revision]);

  // A 202 means queued. Only the provider response updates delivery history.
  useEffect(() => {
    if (!queued) return;
    const timer = window.setTimeout(() => { setQueued(""); refresh(); }, 2500);
    return () => window.clearTimeout(timer);
  }, [queued]);

  const test = async (device?: Device) => {
    if (locked) return;
    setBusy(device?.id ?? "all");
    try {
      const result = device ? await api.testPushDevice(device.id) : await api.testPush();
      const name = device ? deviceName(device.user_agent) : result.devices + (result.devices === 1 ? " device" : " devices");
      toast("Test queued for " + name, "success");
      setQueued(device?.id ?? "all");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Couldn’t queue a test.", "error");
      refresh();
    } finally {
      setBusy("");
    }
  };

  const remove = async (device: Device) => {
    setBusy("remove");
    try {
      if (device.endpoint === mine) {
        await onDisable();
      } else {
        await api.unsubscribePush(device.endpoint);
        setDevices(old => old?.filter(d => d.id !== device.id) ?? []);
        toast("Removed " + deviceName(device.user_agent), "success");
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : "Couldn’t remove this device.", "error");
    } finally {
      setBusy("");
      refresh();
    }
  };

  if (!failed && !devices?.length) return null;
  const local = confirm && mine === confirm.endpoint;
  return (
    <section className="notification-devices" aria-labelledby="device-title">
      <div className="device-tools">
        <h2 id="device-title" className="section-title">Notification devices</h2>
        {devices && devices.length > 1 && (
          <button className="btn small" type="button" disabled={locked || !!queued} onClick={() => void test()}>
            {busy === "all" ? "Queuing…" : "Test all"}
          </button>
        )}
        <button type="button" className="icon-btn" aria-label="Refresh devices" title="Refresh devices" disabled={locked} onClick={refresh}>
          <IconRefresh />
        </button>
      </div>
      <div className="card device-list" aria-busy={loading}>
        {failed && <div className="device-error" role="alert">
          Couldn’t refresh devices.
          <button type="button" className="btn small" onClick={refresh}>Retry</button>
        </div>}
        {devices?.map(device => {
          const current = mine === device.endpoint;
          const name = deviceName(device.user_agent);
          const Icon = /iPhone|iPad|Android/.test(device.user_agent) ? IconPhone : IconMonitor;
          const failures = device.failure_count;
          const last = relativeTime(device.last_success_at ?? device.created_at, now);
          const elapsed = last === "now" ? "just now" : last;
          const action = current ? "Turn off notifications on this device" : "Remove " + name;
          return (
            <div key={device.id} className="device-row">
              <div className="device-icon"><Icon aria-hidden /></div>
              <div className="device-info">
                <div className="name">{name}{current && <span className="pill accent">This device</span>}</div>
                <div className={failures ? "meta bad" : "meta"} title={"Registered " + fullDateTime(device.created_at)}>
                  {failures ? <><IconAlert aria-hidden />{failures} failed {failures === 1 ? "delivery" : "deliveries"}</> :
                    device.last_success_at ? "Accepted " + elapsed : "Registered " + elapsed}
                </div>
              </div>
              <div className="device-actions">
                <button className="btn small" type="button" disabled={locked || queued === "all" || queued === device.id} aria-label={"Test " + name} onClick={() => void test(device)}>
                  {busy === device.id ? "Queuing…" : "Test"}
                </button>
                <button className="icon-btn" type="button" aria-label={action} title={action} disabled={locked} onClick={() => setConfirm(device)}>
                  {current ? <IconBellOff /> : <IconTrash />}
                </button>
              </div>
            </div>
          );
        })}
      </div>
      {!!devices?.length && <p className="device-hint">“Accepted” means the push service received the notification. It can’t tell us whether it appeared on the device.</p>}
      {confirm && (
        <ConfirmSheet
          title={local ? "Turn off notifications here?" : "Remove " + deviceName(confirm.user_agent) + "?"}
          body={local ? "This browser will stop receiving notifications. You can turn them back on in Settings." :
            "This removes the notification subscription registered " + fullDateTime(confirm.created_at) +
            ". The device stays signed in and may register again when Finalechat opens."}
          confirmLabel={local ? "Turn off" : "Remove device"} danger onClose={() => setConfirm(null)}
          onConfirm={() => void remove(confirm)}
        />
      )}
    </section>
  );
}
