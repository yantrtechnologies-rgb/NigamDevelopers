import React, { useEffect, useRef, useState } from "react";
import { X, Clock, BellRing, ArrowRight } from "lucide-react";

// The QR code printed at the turf. A phone camera opens this address; the in-site scanner looks for it.
export const CHECKIN_URL = "https://nigamsturf.com/?checkin=1";
export const isCheckinCode = (text) => /nigamsturf\.com\/?\?checkin=1/i.test(String(text || ""));
const WARN_MS = 5 * 60000; // the alarm goes off this long before the booked end
const clock = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ""}${String(Math.floor((s % 3600) / 60)).padStart(s >= 3600 ? 2 : 1, "0")}:${String(s % 60).padStart(2, "0")}`;
};
const timeOfDay = (ms) => new Date(ms).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });

// Scans the turf's QR code with the phone camera.
export function QrCheckin({ onFound, onSkip, onClose }) {
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let scanner,
      cancelled = false;
    (async () => {
      try {
        const { Html5Qrcode } = await import("html5-qrcode");
        if (cancelled) return;
        scanner = new Html5Qrcode("checkin-qr-reader");
        await scanner.start({ facingMode: "environment" }, { fps: 10, qrbox: { width: 220, height: 220 } }, (text) => {
          if (isCheckinCode(text)) onFound();
          else setProblem("That isn't the Nigam's Turf check-in code. Scan the QR code displayed at the turf.");
        });
      } catch {
        setProblem("The camera could not start. Allow camera access, or start the timer without scanning.");
      }
    })();
    return () => {
      cancelled = true;
      if (scanner) scanner.stop().catch(() => {}).finally(() => scanner.clear());
    };
  }, []);
  return (
    <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <section className="modal" role="dialog" aria-modal="true" aria-label="Scan the turf QR code">
        <button className="close plain" aria-label="Close dialog" onClick={onClose}>
          <X />
        </button>
        <span className="overline">START YOUR GAME</span>
        <h2>Scan the turf QR code.</h2>
        <p>Point your camera at the QR code displayed at Nigam's Turf to start your game timer.</p>
        <div id="checkin-qr-reader" className="qr-reader" />
        {problem && (
          <p className="notice" role="alert">
            {problem}
          </p>
        )}
        <button className="plain timer-skip" onClick={onSkip}>
          Can't scan? Start the timer without it <ArrowRight size={14} />
        </button>
      </section>
    </div>
  );
}

// game: { id, reference, sport, starts, ends } with times in milliseconds.
// The countdown always runs to the booked end time, whenever the customer checked in.
export default function GameTimer({ game, open, onOpen, onClose, armed }) {
  const [now, setNow] = useState(Date.now()),
    [alarmOn, setAlarmOn] = useState(false),
    [ringing, setRinging] = useState(null); // null | "warn" | "end"
  const audio = useRef(null),
    wake = useRef(null),
    rung = useRef({});
  const left = game.ends - now,
    started = now >= game.starts,
    over = left <= 0;

  // Sound needs a tap first: browsers don't let a page make noise on its own.
  const enableAlarm = async () => {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      audio.current ||= new Ctx();
      await audio.current.resume();
      setAlarmOn(true);
    } catch {
      /* no sound on this device: the screen and vibration still warn */
    }
    try {
      wake.current = await navigator.wakeLock?.request("screen"); // keep the screen on during the game
    } catch {
      /* not supported, or the battery saver refused */
    }
    if (window.Notification?.permission === "default") Notification.requestPermission().catch(() => {});
  };
  const beep = (times) => {
    const ctx = audio.current;
    if (!ctx) return;
    for (let i = 0; i < times; i++) {
      const at = ctx.currentTime + i * 0.45,
        osc = ctx.createOscillator(),
        gain = ctx.createGain();
      osc.type = "square";
      osc.frequency.value = i % 2 ? 660 : 880;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.5, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.35);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.4);
    }
  };
  const ring = (kind) => {
    setRinging(kind);
    onOpen();
    beep(kind === "end" ? 14 : 10);
    navigator.vibrate?.(kind === "end" ? [600, 200, 600, 200, 600, 200, 600] : [400, 200, 400, 200, 400]);
    try {
      if (window.Notification?.permission === "granted" && document.hidden)
        new Notification(kind === "end" ? "Time's up at Nigam's Turf" : "5 minutes left at Nigam's Turf", { body: `Your game ends at ${timeOfDay(game.ends)}.`, tag: "turf-timer" });
    } catch {
      /* notifications need a service worker on some phones */
    }
  };

  useEffect(() => {
    if (armed) enableAlarm(); // check-in started from a tap, so sound is allowed straight away
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => {
      clearInterval(timer);
      wake.current?.release?.().catch(() => {});
      audio.current?.close?.().catch(() => {});
    };
  }, []);
  useEffect(() => {
    // Ring once at 5 minutes left and once at the end; not again if the page is reopened later.
    const seen = (kind) => rung.current[kind] || sessionStorage.getItem(`turf-timer-${game.id}-${kind}`);
    const mark = (kind) => {
      rung.current[kind] = true;
      try {
        sessionStorage.setItem(`turf-timer-${game.id}-${kind}`, "1");
      } catch {
        /* private mode */
      }
      ring(kind);
    };
    if (left <= 0 && left > -60000 && !seen("end")) mark("end");
    else if (left > 0 && left <= WARN_MS && !seen("warn")) mark("warn");
  }, [now]);

  const state = over ? "end" : left <= WARN_MS ? "warn" : "";
  if (!open)
    return (
      <button className={`timer-pill ${state}`} onClick={onOpen} aria-label="Open game timer">
        <Clock size={15} /> {over ? "Time's up" : started ? `${clock(left)} left` : `Starts ${timeOfDay(game.starts)}`}
      </button>
    );
  return (
    <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <section className={`modal timer ${state}`} role="dialog" aria-modal="true" aria-label="Game timer">
        <button className="close plain" aria-label="Close dialog" onClick={onClose}>
          <X />
        </button>
        <span className="overline">{over ? "GAME OVER" : started ? "GAME ON" : "CHECKED IN"}</span>
        <div className="timer-clock" role="timer" aria-live="off">
          {over ? "0:00" : clock(started ? left : game.starts - now)}
        </div>
        <p className="timer-state" role="status">
          {over
            ? "Time's up. Please clear the turf for the next team."
            : !started
              ? `Your game starts at ${timeOfDay(game.starts)}.`
              : left <= WARN_MS
                ? "Less than 5 minutes left. Start wrapping up."
                : `Your game ends at ${timeOfDay(game.ends)}.`}
        </p>
        <p>
          {game.sport} · {timeOfDay(game.starts)} to {timeOfDay(game.ends)} · {game.reference}
        </p>
        {ringing && !over && (
          <button className="green" onClick={() => setRinging(null)}>
            <BellRing size={17} /> OK, 5 minutes left
          </button>
        )}
        {!alarmOn && !over && (
          <button className="green" onClick={enableAlarm}>
            <BellRing size={17} /> Turn on the 5-minute alarm
          </button>
        )}
        {alarmOn && !over && !ringing && (
          <small>
            <BellRing size={13} /> Alarm is on. It rings when 5 minutes are left. Keep this page open and your phone's sound
            up.
          </small>
        )}
      </section>
    </div>
  );
}
