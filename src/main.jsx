import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUpRight,
  ArrowRight,
  MapPin,
  Clock,
  Check,
  ShieldCheck,
  Sun,
  Lightbulb,
  Car,
  Users,
  Menu,
  X,
  ChevronRight,
  ChevronLeft,
  Star,
  Mail,
  CalendarDays,
  Trophy,
  Download,
  Camera,
  QrCode,
} from "lucide-react";
import "./style.css";
const CricketGame = React.lazy(() => import("./CricketGame.jsx"));
import GameTimer, { QrCheckin, CHECKIN_URL } from "./GameTimer.jsx";
// True when the page was opened by scanning the QR code at the turf.
const cameFromTurfQr = new URLSearchParams(window.location.search).has("checkin");
const configured = !!(
  import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY
);
// The Supabase client is a large script, so it is only downloaded when someone signs in, books,
// or comes back with a saved sign-in. Until then `db` is null and slots load with a plain request.
let db = null,
  dbLoading = null,
  onSession = () => {};
function needDb() {
  if (!configured) return Promise.resolve(null);
  dbLoading ||= import("@supabase/supabase-js").then(({ createClient }) => {
    db = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY);
    db.auth.onAuthStateChange((_, session) => onSession(session));
    return db;
  });
  return dbLoading;
}
// True when this browser has a saved sign-in, or is returning from a sign-in link.
// The email of someone who set a password on this device, so next time the form opens on "password".
const LOGIN_EMAIL = "nigams-turf-login-email";
function savedLoginEmail() {
  try {
    return localStorage.getItem(LOGIN_EMAIL) || "";
  } catch {
    return "";
  }
}
function mayBeSignedIn() {
  try {
    return (
      /access_token=|error_description=|[?&]code=/.test(window.location.href) ||
      Object.keys(localStorage).some((key) => /^sb-.+-auth-token/.test(key))
    );
  } catch {
    return true;
  }
}
// The hero photo in three sizes, so phones don't download the desktop one. index.html preloads the same set.
const photoAt = (width, quality) =>
  `https://images.unsplash.com/photo-1540747913346-19e32dc3e97e?auto=format&fit=crop&w=${width}&q=${quality}`;
const photo = photoAt(1800, 85),
  photoSet = `${photoAt(800, 75)} 800w, ${photoAt(1200, 80)} 1200w, ${photo} 1800w`;
const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
    new Date(),
  );
const nextBookableTime = () => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date())
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)]),
  );
  const minutes = Math.ceil((parts.hour * 60 + parts.minute + 1) / 30) * 30;
  return minutes > 22 * 60 + 30
    ? "23:59"
    : `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
};
const isOwnerPage = ["/login", "/login/"].includes(window.location.pathname);
// Hourly rates by time of day (India time). Each half hour is charged at the rate for when it starts.
// The server charges by the same table (booking_price_paise in supabase/migrations).
const RATES = [
  { from: 5, to: 12, rate: 1000, name: "Morning", hours: "5 AM to 12 PM" },
  { from: 12, to: 16, rate: 800, name: "Happy hour", hours: "12 PM to 4 PM", happy: true },
  { from: 16, to: 17, rate: 1000, name: "Late afternoon", hours: "4 PM to 5 PM" },
  { from: 17, to: 23, rate: 1500, name: "Evening", hours: "5 PM to 11 PM" },
];
const HAPPY = RATES.find((r) => r.happy);
const rateAt = (minute) => RATES.find((r) => minute < r.to * 60) || RATES[RATES.length - 1];
const minuteOf = (startTime) => Number(startTime.slice(0, 2)) * 60 + Number(startTime.slice(3, 5));
function priceFor(startTime, minutes) {
  const start = minuteOf(startTime);
  let total = 0;
  for (let at = start; at < start + minutes; at += 30) total += rateAt(at).rate / 2;
  return total;
}
const SPORTS = { cricket: "Cricket", football: "Football" };
const rupees = (amount) => `₹${amount.toLocaleString("en-IN")}`;
const bookingQrPayload = (reference) => `nigamsturf:booking:${reference}`;
function App() {
  const [date, setDate] = useState(today()),
    [duration, setDuration] = useState(60),
    [time, setTime] = useState(null),
    [slots, setSlots] = useState([]),
    [loading, setLoading] = useState(false),
    [modal, setModal] = useState(null),
    [menu, setMenu] = useState(false),
    [message, setMessage] = useState(""),
    [session, setSession] = useState(null),
    [bookings, setBookings] = useState([]),
    [bookingsState, setBookingsState] = useState("loading"), // loading | ready | failed
    [email, setEmail] = useState(savedLoginEmail),
    [code, setCode] = useState(""),
    [codeSent, setCodeSent] = useState(false),
    [authMethod, setAuthMethod] = useState("email"),
    [name, setName] = useState(""),
    [phone, setPhone] = useState(""),
    [coupon, setCoupon] = useState(""),
    [hold, setHold] = useState(null),
    [bookingConfirmation, setBookingConfirmation] = useState(null),
    [bookingQr, setBookingQr] = useState(""),
    [busy, setBusy] = useState(false),
    [request, setRequest] = useState(""), // the special-request text, kept while the person signs in
    [requestDate, setRequestDate] = useState(""),
    [requestSent, setRequestSent] = useState(false),
    [requestAfterLogin, setRequestAfterLogin] = useState(false),
    [adminRequests, setAdminRequests] = useState(null), // null until loaded
    [gameOpen, setGameOpen] = useState(false),
    [sport, setSport] = useState("cricket"),
    // Sign-in: a verification code the first time, then email and password once a password is set.
    [loginMode, setLoginMode] = useState(() => (savedLoginEmail() ? "password" : "code")),
    [password, setPassword] = useState(""),
    [passwordAgain, setPasswordAgain] = useState(""),
    [forgotPassword, setForgotPassword] = useState(false),
    [scanOpen, setScanOpen] = useState(false), // the turf QR scanner
    [checkedIn, setCheckedIn] = useState(null), // the game the customer just checked in to
    [timerOpen, setTimerOpen] = useState(false),
    [timerArmed, setTimerArmed] = useState(false), // check-in came from a tap, so the alarm may sound
    [checkinAfterLogin, setCheckinAfterLogin] = useState(false),
    [turfQr, setTurfQr] = useState(""),
    [points, setPoints] = useState(null),
    [usePoints, setUsePoints] = useState(true);
  const [adminId, setAdminId] = useState(""),
    [adminPassword, setAdminPassword] = useState(""),
    [adminData, setAdminData] = useState(null),
    [scanning, setScanning] = useState(false),
    [scanReference, setScanReference] = useState(""),
    [scannedBooking, setScannedBooking] = useState(null),
    [adminForm, setAdminForm] = useState({
      date: today(),
      start: "05:00",
      duration: 60,
      name: "",
      mobile: "",
      payment_method: "cash",
      sport: "cricket",
      reason: "Owner block",
    });
  const scannerRef = useRef(null);
  const price = time ? priceFor(time.start_time, duration) : 0;
  // Turf Points: 1 point is ₹1 off, up to a share of the booking. The server makes the final call.
  const maxPoints = points ? Math.min(points.balance, Math.floor((price * points.max_percent) / 100)) : 0,
    pointsToUse = usePoints ? maxPoints : 0;
  const displayedSlots = (
    configured
      ? slots
      : Array.from({ length: 36 }, (_, i) => ({
          start_time: `${String(5 + Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`,
          status: "preview",
        }))
  )
    .filter((s) => {
      const start =
        Number(s.start_time.slice(0, 2)) * 60 +
        Number(s.start_time.slice(3, 5));
      return start >= 300 && start + duration <= 1380;
    })
    .map((s) => ({
      ...s,
      status:
        configured &&
        s.status === "available" &&
        Array.from({ length: duration / 30 }, (_, i) => {
          const start =
            Number(s.start_time.slice(0, 2)) * 60 +
            Number(s.start_time.slice(3, 5)) +
            i * 30;
          return slots.find(
            (x) =>
              Number(x.start_time.slice(0, 2)) * 60 +
                Number(x.start_time.slice(3, 5)) ===
              start,
          )?.status;
        }).some((status) => status !== "available")
          ? "unavailable"
          : s.status,
    }));
  // The start-time drop-down lists only times that can be booked for the chosen length.
  const openTimes = displayedSlots.filter((s) => !configured || s.status === "available"),
    // Null once someone else takes the time, so Continue can't offer a slot the list no longer shows.
    chosen = openTimes.find((s) => s.start_time === time?.start_time) || null,
    hourOf = (s) => Number(s.start_time.slice(0, 2)),
    clock = (s) => `${hourOf(s) % 12 || 12}:${s.start_time.slice(3, 5)} ${hourOf(s) < 12 ? "AM" : "PM"}`;
  useEffect(() => {
    onSession = setSession;
    if (!configured || !(isOwnerPage || cameFromTurfQr || mayBeSignedIn())) return;
    needDb().then(async () => {
      const { data } = await db.auth.getSession();
      setSession(data.session);
      if (cameFromTurfQr && !isOwnerPage) {
        window.history.replaceState(null, "", window.location.pathname); // a reload shouldn't check in again
        if (data.session) startCheckin(false);
        else {
          open("login");
          setCheckinAfterLogin(true);
          setMessage("Sign in to start your game timer.");
        }
      }
      if (isOwnerPage && data.session) {
        const dashboard = await db.rpc("admin_dashboard");
        if (!dashboard.error) {
          setAdminData(dashboard.data);
          loadRequests();
        }
      }
    });
  }, []);
  // Turf Points are earned in the Super Over game and spent as a booking discount.
  async function loadPoints() {
    if (!db || !session || isOwnerPage) return setPoints(null);
    const { data, error } = await db.rpc("my_game_points");
    setPoints(error ? null : data);
  }
  useEffect(() => {
    loadPoints();
    setBookings([]);
    setBookingsState("loading");
    if (!isOwnerPage) loadBookings();
  }, [session?.user?.id]);
  // Confirmed games that haven't finished yet, soonest first, for the panel at the top of the page.
  const startOf = (b) => new Date(`${b.booking_date}T${b.start_time}+05:30`).getTime();
  const upcoming = bookings
    .filter((b) => b.status === "confirmed" && startOf(b) + b.duration_minutes * 60000 > Date.now())
    .sort((a, b) => startOf(a) - startOf(b));
  // The phone's Back button closes the game or a pop-up instead of leaving the site:
  // opening one adds a step to the browser's history, and going back removes it.
  // The game being played: the one just checked in to, or one checked in earlier that hasn't ended.
  const activeBooking = bookings.find((b) => b.status === "confirmed" && b.checked_in_at && startOf(b) + b.duration_minutes * 60000 > Date.now() - 5 * 60000);
  const game =
    checkedIn ||
    (activeBooking && {
      id: activeBooking.id,
      reference: activeBooking.reference,
      sport: SPORTS[activeBooking.sport] || "Cricket",
      starts: startOf(activeBooking),
      ends: startOf(activeBooking) + activeBooking.duration_minutes * 60000,
    });
  // Marks the customer's current booking as checked in and shows its timer.
  async function startCheckin(fromTap) {
    setScanOpen(false);
    await needDb();
    const { data, error } = await db.rpc("check_in_booking");
    if (error) {
      setModal("checkin-problem");
      setMessage(error.message);
      return;
    }
    setTimerArmed(fromTap);
    setCheckedIn({
      id: data.id,
      reference: data.reference,
      sport: SPORTS[data.sport] || "Cricket",
      starts: new Date(data.starts_at).getTime(),
      ends: new Date(data.ends_at).getTime(),
    });
    setModal(null);
    setTimerOpen(true);
  }
  useEffect(() => {
    if (!adminData || turfQr) return;
    import("qrcode").then((qr) => qr.default.toDataURL(CHECKIN_URL, { width: 720, margin: 2, color: { dark: "#173e2b", light: "#ffffff" } })).then(setTurfQr);
  }, [adminData]);
  const overlayOpen = gameOpen || !!modal || scanOpen || timerOpen;
  useEffect(() => {
    if (!overlayOpen) return;
    window.history.scrollRestoration = "manual"; // stay where the visitor was on the page
    window.history.pushState({ overlay: true }, "");
    const close = () => {
      setGameOpen(false);
      setModal(null);
      setScanOpen(false);
      setTimerOpen(false);
    };
    window.addEventListener("popstate", close);
    return () => {
      window.removeEventListener("popstate", close);
      if (window.history.state?.overlay) window.history.back(); // closed with a button: drop the extra step
    };
  }, [overlayOpen]);
  async function awardPoints(result) {
    if (!db || !session) return null;
    const { data, error } = await db.rpc("award_game_points", {
      p_result: result === "win" ? "win" : "loss",
    });
    if (error) return null;
    setPoints((p) => p && { ...p, balance: data.balance, scored_today: data.scored_today });
    return data;
  }
  // Availability is public, so it is fetched directly without waiting for the Supabase client.
  async function refresh() {
    if (!configured || isOwnerPage) return;
    setLoading(true);
    let rows = null,
      problem = "";
    try {
      const key = import.meta.env.VITE_SUPABASE_ANON_KEY,
        response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/rest/v1/rpc/available_slots`, {
          method: "POST",
          headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({ p_date: date }),
        }),
        body = await response.json();
      if (response.ok) rows = body;
      else problem = body?.message || "Could not load availability.";
    } catch {
      problem = "Could not load availability. Check your connection.";
    }
    setSlots(Array.isArray(rows) ? rows : []);
    setMessage(problem);
    setLoading(false);
  }
  useEffect(() => {
    setTime(null);
    setSlots([]); // don't offer the previous date's times while the new ones load
    refresh();
    if (!configured) return;
    const timer = setInterval(refresh, 15000);
    return () => clearInterval(timer);
  }, [date]);
  useEffect(() => {
    if (!scanning || !isOwnerPage || !adminData) return;
    let cancelled = false;
    (async () => {
      try {
        const { Html5Qrcode } = await import("html5-qrcode");
        if (cancelled) return;
        const scanner = new Html5Qrcode("admin-qr-reader");
        scannerRef.current = scanner;
        await scanner.start(
          { facingMode: "environment" },
          { fps: 10, qrbox: { width: 230, height: 230 } },
          (decodedText) => {
            findScannedBooking(decodedText);
            setScanning(false);
          },
          () => {},
        );
      } catch (error) {
        setScanning(false);
        setMessage(
          error?.message ||
            "The camera could not start. Allow camera access or enter the booking reference manually.",
        );
      }
    })();
    return () => {
      cancelled = true;
      const scanner = scannerRef.current;
      scannerRef.current = null;
      if (scanner) scanner.stop().catch(() => {}).finally(() => scanner.clear());
    };
  }, [scanning, adminData]);
  function open(m) {
    setMessage("");
    setMenu(false);
    setModal(m);
    setRequestAfterLogin(false);
    setCheckinAfterLogin(false);
    if (m !== "confirmation") needDb(); // start the download while the person reads the form
    if (m === "bookings") loadBookings(m);
  }
  async function loadBookings(m) {
    if (!db || !session) return;
    const { data, error } = await db
      .from("bookings")
      .select("*")
      .eq("user_id", session.user.id) // an owner can read every booking; this list is only their own
      .order("created_at", { ascending: false });
    setBookingsState(error ? "failed" : "ready");
    if (error) {
      if (m) setMessage(error.message);
      return;
    }
    setBookings(data || []);
  }
  // Where a newly signed-in person lands. viaCode: they used a verification code, not a password.
  function afterSignIn(user, viaCode) {
    setMessage("");
    setPassword("");
    if (checkinAfterLogin) {
      setCheckinAfterLogin(false);
      setModal(null);
      startCheckin(true);
      return;
    }
    if (requestAfterLogin) {
      setRequestAfterLogin(false);
      setModal("request"); // back to the request they were writing
      return;
    }
    // After a code sign-in, offer a password: to someone who has none yet, or who said they forgot theirs.
    if (viaCode && (forgotPassword || !user?.user_metadata?.has_password)) {
      setPasswordAgain("");
      setModal("set-password");
      return;
    }
    setModal(null);
    if (!time) window.scrollTo({ top: 0 }); // show My bookings, unless they are part-way through booking a slot
  }
  async function passwordLogin(e) {
    e.preventDefault();
    await needDb();
    if (!db) return;
    setBusy(true);
    const { data, error } = await db.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) {
      setMessage(
        /invalid login credentials/i.test(error.message)
          ? "Wrong email or password. If you haven't set a password yet, sign in with a verification code."
          : error.message,
      );
      return;
    }
    afterSignIn(data.user, false);
  }
  async function savePassword(e) {
    e.preventDefault();
    if (password !== passwordAgain) {
      setMessage("The two passwords don't match.");
      return;
    }
    setBusy(true);
    const { error } = await db.auth.updateUser({ password, data: { has_password: true } });
    setBusy(false);
    if (error) {
      setMessage(
        /reauth|recent/i.test(error.message)
          ? "For your security, sign out and sign in again with a verification code, then set your password."
          : error.message,
      );
      return;
    }
    try {
      if (session?.user?.email) localStorage.setItem(LOGIN_EMAIL, session.user.email);
    } catch {
      /* private mode: the form just opens on "verification code" next time */
    }
    setForgotPassword(false);
    setPassword("");
    setPasswordAgain("");
    setLoginMode("password");
    setMessage("");
    setModal("password-saved");
  }
  async function login(e) {
    e.preventDefault();
    await needDb();
    if (!db) {
      setMessage(
        "Online sign-in will be available once Supabase is connected.",
      );
      return;
    }
    setBusy(true);
    if (codeSent) {
      const destination = authMethod === "phone" ? `+91${phone}` : email;
      const { data: verified, error } = await db.auth.verifyOtp(
        authMethod === "phone"
          ? { phone: destination, token: code.trim(), type: "sms" }
          : { email: destination, token: code.trim(), type: "email" },
      );
      setBusy(false);
      if (error) {
        setMessage(error.message);
        return;
      }
      setCode("");
      setCodeSent(false);
      afterSignIn(verified.user, true);
      return;
    }
    const destination = authMethod === "phone" ? `+91${phone}` : email;
    const { error } = await db.auth.signInWithOtp(
      authMethod === "phone"
        ? { phone: destination, options: { data: { name, mobile: phone, email_contact: email } } }
        : { email: destination, options: { data: { name, mobile: phone } } },
    );
    setBusy(false);
    if (error) {
      setMessage(error.message);
      return;
    }
    setCodeSent(true);
    setMessage(
      authMethod === "phone"
        ? `SMS sent successfully. Enter the verification code sent to +91 ${phone}.`
        : `Email sent successfully. Enter the verification code sent to ${email}.`,
    );
  }
  async function checkout(e) {
    e.preventDefault();
    await needDb();
    if (!db) {
      setMessage(
        "Online booking is not open yet. No slot has been reserved and no payment will be collected.",
      );
      return;
    }
    if (!session) {
      open("login");
      return;
    }
    setBusy(true);
    const { data, error } = await db.functions.invoke("checkout", {
      body: {
        date,
        start: time.start_time,
        duration,
        name,
        mobile: phone,
        coupon,
        points: pointsToUse,
      },
    });
    setBusy(false);
    if (error) {
      setMessage(error.message);
      return;
    }
    setHold(data);
    loadPoints();
    // Note the sport on the booking. The slot and price don't depend on it, so a failure here doesn't stop payment.
    if (sport !== "cricket") await db.rpc("set_booking_sport", { p_sport: sport, p_order: data.order_id });
    const releaseUnpaidHold = async (message) => {
      const result = await db.functions.invoke("release-booking", {
        body: { order_id: data.order_id },
      });
      setHold(null);
      loadPoints();
      setMessage(
        result.error
          ? "Checkout closed. The reservation will expire automatically shortly."
          : message,
      );
      refresh();
    };
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => {
      const checkoutWindow = new window.Razorpay({
        key: data.key_id,
        order_id: data.order_id,
        amount: data.amount,
        currency: "INR",
        name: "Nigam's Turf",
        prefill: { name, email: session.user.email, contact: phone },
        handler: async (response) => {
          setMessage("Verifying your payment…");
          const result = await db.functions.invoke("verify-payment", {
            body: response,
          });
          if (result.error) {
            setMessage("Payment verification is pending. Check My bookings before retrying.");
          } else {
            const confirmation = result.data.booking || {
              reference: result.data.reference,
              booking_date: date,
              start_time: time.start_time,
              duration_minutes: duration,
              customer_name: name,
              mobile: phone,
              amount_paise: data.amount,
            };
            setBookingConfirmation(confirmation);
            loadPoints();
            loadBookings();
            setBookingQr(
              await (await import("qrcode")).default.toDataURL(bookingQrPayload(confirmation.reference), {
                width: 280,
                margin: 2,
                color: { dark: "#173e2b", light: "#ffffff" },
              }),
            );
            setModal("confirmation");
            setMessage("Payment confirmed. A confirmation email with your booking QR code and invoice has been sent.");
          }
          refresh();
        },
        modal: {
          ondismiss: () =>
            releaseUnpaidHold(
              "Payment cancelled. The time slot is available again.",
            ),
        },
      });
      checkoutWindow.on("payment.failed", () =>
        releaseUnpaidHold(
          "Payment failed. The time slot is available again.",
        ),
      );
      checkoutWindow.open();
    };
    script.onerror = () =>
      releaseUnpaidHold(
        "Payment service could not load. The time slot is available again.",
      );
    document.body.appendChild(script);
  }
  async function cancel(b) {
    setBusy(true);
    const { error } = await db.functions.invoke("cancel-booking", {
      body: { booking_id: b.id },
    });
    setBusy(false);
    setMessage(
      error?.message ||
        "Cancellation requested. Refund status will appear on your booking.",
    );
    loadBookings();
  }
  function openRequest() {
    setRequestSent(false);
    setRequestDate(date);
    open("request");
  }
  async function sendRequest(e) {
    e.preventDefault();
    await needDb();
    if (!db) {
      setMessage("Requests are not open yet.");
      return;
    }
    if (!session) {
      open("login");
      setRequestAfterLogin(true);
      return;
    }
    setBusy(true);
    // Saves the request and emails the venue.
    const { error } = await db.functions.invoke("special-request", {
      body: { name, mobile: phone, date: requestDate || null, message: request },
    });
    // The function explains a refusal in its reply; the error itself only says the call failed.
    const reason = error && (await error.context?.json?.().catch(() => null))?.error;
    setBusy(false);
    if (error) {
      setMessage(reason || "Your request could not be sent. Please try again.");
      return;
    }
    setMessage("");
    setRequest("");
    setRequestSent(true);
  }
  async function loadRequests() {
    const { data, error } = await db.rpc("admin_booking_requests");
    setAdminRequests(error ? null : data);
  }
  async function setRequestStatus(id, status) {
    setBusy(true);
    const { error } = await db.rpc("admin_set_request_status", { p_request: id, p_status: status });
    setBusy(false);
    if (error) setMessage(error.message);
    else await loadRequests();
  }
  async function loadAdmin() {
    const { data, error } = await db.rpc("admin_dashboard");
    if (error) {
      setAdminData(null);
      setMessage(error.message);
      return false;
    }
    setAdminData(data);
    setMessage("");
    loadRequests();
    return true;
  }
  async function adminLogin(e) {
    e.preventDefault();
    await needDb();
    setBusy(true);
    const adminEmail = `${adminId.trim().toLowerCase()}@nigamsturf.local`;
    const { error } = await db.auth.signInWithPassword({
      email: adminEmail,
      password: adminPassword,
    });
    if (error) {
      setBusy(false);
      setMessage("Invalid administrator ID or password.");
      return;
    }
    const ok = await loadAdmin();
    setBusy(false);
    if (!ok) await db.auth.signOut();
  }
  async function adminCreate(e) {
    e.preventDefault();
    setBusy(true);
    const { data: created, error } = await db.rpc("admin_create_booking", {
      p_date: adminForm.date,
      p_start: adminForm.start,
      p_duration: +adminForm.duration,
      p_name: adminForm.name,
      p_mobile: adminForm.mobile,
      p_payment_method: adminForm.payment_method,
    });
    setBusy(false);
    if (error) {
      setMessage(error.message);
      return;
    }
    if (adminForm.sport !== "cricket" && created?.id)
      await db.rpc("set_booking_sport", { p_sport: adminForm.sport, p_booking: created.id });
    setAdminForm({ ...adminForm, name: "", mobile: "" });
    setMessage("Booking created successfully.");
    await loadAdmin();
    refresh();
  }
  async function adminBlock(fullDay = false) {
    if (!adminForm.reason.trim()) {
      setMessage("Please enter a reason before blocking availability.");
      return;
    }
    if (adminForm.date < today() || (adminForm.date === today() && (fullDay || adminForm.start < nextBookableTime()))) {
      setMessage("Past dates and times cannot be blocked.");
      return;
    }
    setBusy(true);
    const { error } = await db.rpc("admin_block_period", {
      p_date: adminForm.date,
      p_start: fullDay ? "05:00" : adminForm.start,
      p_duration: fullDay ? 1080 : +adminForm.duration,
      p_reason: adminForm.reason,
    });
    setBusy(false);
    if (error) {
      setMessage(error.message);
      return;
    }
    setMessage(
      fullDay ? "Day blocked successfully." : "Slot blocked successfully.",
    );
    await loadAdmin();
    refresh();
  }
  async function removeBlock(id) {
    setBusy(true);
    const { error } = await db.rpc("admin_remove_block", { p_block: id });
    setBusy(false);
    if (error) {
      setMessage(error.message);
      return;
    }
    setMessage("Block removed.");
    await loadAdmin();
    refresh();
  }
  function findScannedBooking(value) {
    const reference = String(value || "").match(/SBL-CRT-\d{8}-\d{6}/i)?.[0]?.toUpperCase();
    if (!reference) {
      setScannedBooking(null);
      setMessage("This is not a valid Nigam's Turf booking QR code.");
      return;
    }
    const booking = adminData?.bookings?.find(
      (item) => item.reference?.toUpperCase() === reference,
    );
    setScanReference(reference);
    setScannedBooking(booking || null);
    setMessage(
      booking
        ? "Booking QR verified successfully."
        : `No booking was found for ${reference}.`,
    );
  }
  const book = () =>
    document
      .getElementById("booking")
      .scrollIntoView({ behavior: "smooth", block: "center" });
  const ownerPanel = (
    <section className="modal admin-modal owner-panel" aria-label="Owner dashboard">
            <span className="overline">OWNER WORKSPACE</span><h2>Owner dashboard</h2>
            {!adminData ? (
              <><p>Sign in with your administrator ID and password.</p><form onSubmit={adminLogin}>
                <label>Admin ID<input required value={adminId} onChange={(e) => setAdminId(e.target.value)} autoComplete="username" /></label>
                <label>Password<input required type="password" value={adminPassword} onChange={(e) => setAdminPassword(e.target.value)} autoComplete="current-password" /></label>
                <button className="green" disabled={busy}>{busy ? "Signing in…" : "Sign in as owner"}<ArrowRight size={17} /></button>
              </form></>
            ) : (
              <>
                <div className="admin-stats"><article><span>Collected revenue</span><strong>₹{(adminData.revenue_paise / 100).toLocaleString("en-IN")}</strong></article><article><span>Confirmed bookings</span><strong>{adminData.confirmed_count}</strong></article></div>
                <div className="admin-grid">
                  <form onSubmit={adminCreate}><h3>Create manual booking</h3>
                    <label>Date<input required type="date" min={today()} value={adminForm.date} onChange={(e) => setAdminForm({ ...adminForm, date: e.target.value })} /></label>
                    <label>Start time<input required type="time" min={adminForm.date === today() ? nextBookableTime() : "05:00"} max="22:30" step="1800" value={adminForm.start} onChange={(e) => setAdminForm({ ...adminForm, start: e.target.value })} /></label>
                    <label>Duration<select value={adminForm.duration} onChange={(e) => setAdminForm({ ...adminForm, duration: +e.target.value })}>{[60, 90, 120].map((n) => <option key={n} value={n}>{n} minutes</option>)}</select></label>
                    <label>Sport<select value={adminForm.sport} onChange={(e) => setAdminForm({ ...adminForm, sport: e.target.value })}>{Object.entries(SPORTS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
                    <label>Customer name<input required value={adminForm.name} onChange={(e) => setAdminForm({ ...adminForm, name: e.target.value })} /></label>
                    <label>Mobile<input required pattern="[6-9][0-9]{9}" value={adminForm.mobile} onChange={(e) => setAdminForm({ ...adminForm, mobile: e.target.value })} /></label>
                    <label>Payment<select value={adminForm.payment_method} onChange={(e) => setAdminForm({ ...adminForm, payment_method: e.target.value })}><option value="cash">Cash payment</option><option value="complimentary">No payment / complimentary</option></select></label>
                    <button className="green" disabled={busy}>Create booking</button>
                  </form>
                  <div><h3>Block availability</h3><p>The date, time and duration selected on the left are used for slot blocking.</p>
                    <label>Reason (required)<input required value={adminForm.reason} onChange={(e) => setAdminForm({ ...adminForm, reason: e.target.value })} /></label>
                    <div className="admin-actions"><button className="outline" disabled={busy || !adminForm.reason.trim()} onClick={() => adminBlock(false)}>Block selected slot</button><button className="outline" disabled={busy || !adminForm.reason.trim() || adminForm.date <= today()} onClick={() => adminBlock(true)}>Block entire day</button></div>
                    <h3>Active blocks</h3><div className="admin-list">{!adminData.blocks.length ? <p>No blocked periods.</p> : adminData.blocks.map((b) => <article key={b.id}><span><strong>{new Date(b.start_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}</strong> – {new Date(b.end_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}<br />Reason: {b.reason}</span><button className="plain" onClick={() => removeBlock(b.id)}>Remove</button></article>)}</div>
                  </div>
                </div>
                <section className="admin-scanner">
                  <h3>Special requests{adminRequests?.some((r) => r.status === "new") ? ` (${adminRequests.filter((r) => r.status === "new").length} new)` : ""}</h3>
                  <p>Customers asking for longer games or other times. Call them, then create the booking above if you agree.</p>
                  <button className="outline" type="button" onClick={loadRequests}>Refresh requests</button>
                  <div className="admin-requests">
                    {adminRequests === null ? <p>Requests could not be loaded yet.</p> : !adminRequests.length ? <p>No special requests yet.</p> : adminRequests.map((r) => (
                      <article key={r.id} className={r.status}>
                        <b>{r.customer_name} · <a href={`tel:+91${r.mobile}`}>{r.mobile}</a></b>
                        <p className="request-text">{r.message}</p>
                        <span>{r.preferred_date ? `For ${r.preferred_date} · ` : ""}Sent {new Date(r.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}{r.email ? ` · ${r.email}` : ""}</span>
                        <button className="plain" type="button" disabled={busy} onClick={() => setRequestStatus(r.id, r.status === "new" ? "done" : "new")}>{r.status === "new" ? "Mark as done" : "Done · reopen"}</button>
                      </article>
                    ))}
                  </div>
                </section>
                <section className="admin-scanner turf-qr">
                  <div>
                    <h3>Turf check-in QR</h3>
                    <p>Print this and display it at the turf. Customers scan it with their phone to start their game timer, which warns them when 5 minutes are left.</p>
                    {turfQr && <a className="outline" href={turfQr} download="nigams-turf-check-in-qr.png"><Download size={16} /> Download QR to print</a>}
                  </div>
                  {turfQr && <img src={turfQr} alt="QR code customers scan to start their game timer" />}
                </section>
                <section className="admin-scanner">
                  <h3>Scan booking QR</h3>
                  <p>Scan the customer's booking QR or enter its reference to view the confirmed booking.</p>
                  <div className="admin-actions">
                    <button className="outline" type="button" onClick={() => setScanning((value) => !value)}><Camera size={17} /> {scanning ? "Stop camera" : "Open scanner"}</button>
                  </div>
                  {scanning && <div id="admin-qr-reader" className="qr-reader" />}
                  <form className="scan-reference" onSubmit={(event) => { event.preventDefault(); findScannedBooking(scanReference); }}>
                    <label>Booking reference<input required placeholder="SBL-CRT-YYYYMMDD-000000" value={scanReference} onChange={(event) => setScanReference(event.target.value.toUpperCase())} /></label>
                    <button className="green">Find booking</button>
                  </form>
                  {scannedBooking && <article className="scanned-booking">
                    <div><QrCode size={28} /><strong>Verified booking</strong></div>
                    <h3>{scannedBooking.reference}</h3>
                    <p><b>{scannedBooking.customer_name}</b> · {scannedBooking.mobile}</p>
                    <p>{scannedBooking.booking_date} · {String(scannedBooking.start_time).slice(0, 5)} IST · {scannedBooking.duration_minutes} minutes · {SPORTS[scannedBooking.sport] || "Cricket"}</p>
                    <span>{scannedBooking.status} · {scannedBooking.payment_method} · Paid ₹{((scannedBooking.amount_paid_paise || 0) / 100).toLocaleString("en-IN")}</span>
                  </article>}
                </section>
                <h3>All bookings</h3><div className="booking-list admin-bookings">{!adminData.bookings.length ? <p>No bookings yet.</p> : adminData.bookings.map((b) => <article key={b.id}><b>{b.reference || "Payment pending"} · {b.customer_name}</b><p>{b.booking_date} · {String(b.start_time).slice(0, 5)} IST · {b.duration_minutes} minutes · {SPORTS[b.sport] || "Cricket"} · {b.mobile}</p><span>{b.status} · {b.payment_method} · Paid ₹{((b.amount_paid_paise || 0) / 100).toLocaleString("en-IN")}{b.checked_in_at ? ` · Checked in ${new Date(b.checked_in_at).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" })}` : ""}</span></article>)}</div>
                <button className="plain" onClick={async () => { await db.auth.signOut(); setAdminData(null); setAdminPassword(""); setMessage(""); }}>Sign out owner</button>
              </>
            )}
            {message && <p className="notice" role="status">{message}</p>}
    </section>
  );
  if (isOwnerPage)
    return (
      <>
        <header>
          <a className="brand" href="/">
            <img className="brand-logo" src="/nigam-logo-small.webp"
            width="64"
            height="51" alt="Nigam Developers logo" />
            Nigam&apos;s Turf
          </a>
          <a className="plain" href="/">Back to website</a>
        </header>
        <main className="owner-page">{ownerPanel}</main>
      </>
    );
  return (
    <>
      <header>
        <a className="brand" href="#">
          <img
            className="brand-logo"
            src="/nigam-logo-small.webp"
            width="64"
            height="51"
            alt="Nigam Developers logo"
          />
          Nigam's Turf
        </a>
        <nav className={menu ? "open" : ""}>
          <a href="#facilities">The turf</a>
          <a href="#pricing">Pricing</a>
          <a href="#how">How it works</a>
          <a href="#play">Play</a>
          <a href="#location">
            Find us <ArrowUpRight size={13} />
          </a>
        </nav>
        <div className="nav-right">
          <button
            className={session ? "my-bookings" : "plain"}
            onClick={() => open(session ? "bookings" : "login")}
          >
            {session && <CalendarDays size={15} />}
            {session ? "My bookings" : "Log in"}
          </button>
          <button className="green small" onClick={book}>
            Book a slot <ArrowUpRight size={16} />
          </button>
          <button
            className="hamburger plain"
            aria-label="Toggle navigation"
            onClick={() => setMenu(!menu)}
          >
            <Menu />
          </button>
        </div>
      </header>
      <div className="announce" role="note">
        <span>
          <b>We support girls’ sports.</b> Girls’ and women’s teams are always welcome.
        </span>
        <span>
          <b>Happy hour {rupees(HAPPY.rate)} an hour</b>, every day, {HAPPY.hours}.
        </span>
      </div>
      <main>
        {session && (
          <section className="my-games" aria-label="My bookings">
            <div className="my-games-top">
              <h2>My bookings</h2>
              <span className="my-games-actions">
                {upcoming.length > 0 && !game && (
                  <button className="start-game" onClick={() => setScanOpen(true)}>
                    <QrCode size={15} /> Start my game
                  </button>
                )}
                <button className="plain" onClick={() => open("bookings")}>
                  View all <ArrowRight size={14} />
                </button>
              </span>
            </div>
            {upcoming.length ? (
              <div className="my-games-list">
                {upcoming.slice(0, 3).map((b) => (
                  <article key={b.id}>
                    <b>
                      {new Date(startOf(b)).toLocaleString("en-IN", {
                        timeZone: "Asia/Kolkata",
                        weekday: "short",
                        day: "numeric",
                        month: "short",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </b>
                    <span>
                      {SPORTS[b.sport] || "Cricket"} · {b.duration_minutes} minutes · {b.reference}
                    </span>
                  </article>
                ))}
              </div>
            ) : (
              <p>
                {bookingsState === "loading"
                  ? "Loading your bookings…"
                  : bookingsState === "failed"
                    ? "Your bookings could not be loaded. Tap View all to try again."
                    : "You have no upcoming bookings."}
                {bookingsState === "ready" && (
                  <button className="plain" onClick={book}>
                    Book a slot <ArrowRight size={14} />
                  </button>
                )}
              </p>
            )}
          </section>
        )}
        <section className="hero">
          <img
            className="hero-image"
            src={photo}
            srcSet={photoSet}
            sizes="100vw"
            fetchPriority="high"
            alt="Floodlit sports ground at night"
          />
          <div className="hero-shade" />
          <div className="hero-content">
            {/* The small line sits inside the heading so search engines read "Sambalpur", "cricket" and "football" in it. */}
            <h1>
              <span className="eyebrow">
                <span /> SAMBALPUR’S HOME OF CRICKET AND FOOTBALL
              </span>
              Less scrolling.
              <br />
              More <em>scoring.</em>
            </h1>
            <p>
              Your squad. A perfect pitch. A game worth showing up for.
              <br className="desktop" /> Book Nigam's Turf, a floodlit turf for cricket and football in Sambalpur, by the hour.
            </p>
            <button className="lime" onClick={book}>
              Let’s play <ArrowUpRight size={19} />
            </button>
            <div className="hero-bottom">
              <span>
                <MapPin size={15} /> Sambalpur, Odisha
              </span>
              <span>
                <Clock size={15} /> 5 AM – 11 PM · Every day
              </span>
            </div>
          </div>
          <div className="hero-stamp">
            <span>BUILT FOR THE</span>
            <Trophy size={29} />
            <span>LOVE OF THE GAME</span>
          </div>
          <div className="image-caption">GOOD TIMES. GREAT INNINGS.</div>
        </section>
        <section id="booking" className="booking">
          <div className="booking-title">
            <div>
              <span className="overline">MAKE TIME FOR YOUR GAME</span>
              <h2>Your next innings starts here.</h2>
            </div>
            <span className="live">
              <i />
              {configured ? "Live availability" : "Booking preview"}
            </span>
          </div>
          <div className="booking-controls">
            <label>
              <span>
                <CalendarDays size={15} /> PICK A DATE
              </span>
              <input
                aria-label="Booking date"
                type="date"
                min={today()}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
            <label>
              <span>
                <Clock size={15} /> PLAY FOR
              </span>
              <select
                value={duration}
                onChange={(e) => {
                  setDuration(+e.target.value);
                  setTime(null);
                }}
              >
                {[60, 90, 120].map((n) => (
                  <option key={n} value={n}>
                    {n / 60} {n === 60 ? "hour" : "hours"}
                  </option>
                ))}
              </select>
            </label>
            <label className="start-time">
              <span>
                <Clock size={15} /> START TIME (IST)
              </span>
              <select
                aria-label="Start time"
                value={chosen?.start_time || ""}
                disabled={!openTimes.length}
                onChange={(e) => setTime(openTimes.find((s) => s.start_time === e.target.value) || null)}
              >
                <option value="">
                  {openTimes.length ? "Choose a time" : loading ? "Checking times…" : "No times available"}
                </option>
                {[
                  ["Morning", 0, 12],
                  ["Afternoon", 12, 17],
                  ["Evening", 17, 24],
                ].map(([part, from, to]) => {
                  const times = openTimes.filter((s) => hourOf(s) >= from && hourOf(s) < to);
                  return (
                    times.length > 0 && (
                      <optgroup key={part} label={part}>
                        {times.map((s) => (
                          <option key={s.start_time} value={s.start_time}>
                            {clock(s)} · {rupees(priceFor(s.start_time, duration))}
                            {rateAt(minuteOf(s.start_time)).happy ? " · Happy hour" : ""}
                          </option>
                        ))}
                      </optgroup>
                    )
                  );
                })}
              </select>
            </label>
            <label>
              <span>
                <Trophy size={15} /> YOUR SPORT
              </span>
              <select aria-label="Sport" value={sport} onChange={(e) => setSport(e.target.value)}>
                {Object.entries(SPORTS).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {configured && !loading && !openTimes.length && (
            <p className="no-times">No start times are available for this date and length. Try another date or a shorter game.</p>
          )}
          <button type="button" className="request-link" onClick={openRequest}>
            <span>
              <b>Need more hours or a different time?</b> Send us a special request.
            </span>
            <ArrowRight size={16} />
          </button>
          <div className="booking-footer">
            <span>
              <ShieldCheck size={16} />{" "}
              {configured
                ? "Secure payments. Instant confirmation."
                : "Explore your next game. Online bookings opening soon."}
            </span>
            <button
              className="green"
              disabled={!chosen}
              onClick={() => open("checkout")}
            >
              {chosen
                ? `Continue · ₹${price.toLocaleString("en-IN")}`
                : "Choose a start time"}{" "}
              <ArrowRight size={17} />
            </button>
          </div>
        </section>
        <section className="trust-strip">
          <span>
            <span className="stars">★★★★★</span> Cricket and football
          </span>
          <span>
            <ShieldCheck /> Safe, enclosed playing area
          </span>
          <span>
            <Users /> Bring your whole squad
          </span>
          <span>
            <Sun /> More play. Every day.
          </span>
        </section>
        <section id="facilities" className="facilities section">
          <div className="section-top">
            <div>
              <span className="overline">THE GROUND MAKES THE GAME</span>
              <h2>
                Big game energy.
                <br />
                Everything you need.
              </h2>
            </div>
            <p>
              From the first ball to the last over, we’ve got you covered.
              <br />
              Just bring your team. We’ll take care of the ground.
            </p>
          </div>
          <div className="facility-grid">
            <div className="facility-photo">
              <img
                src="https://images.unsplash.com/photo-1531415074968-036ba1b575da?auto=format&fit=crop&w=1000&q=85"
                alt="Cricket match on a green field"
                loading="lazy"
              />
              <span>
                YOUR HOME GROUND, UPGRADED. <ArrowUpRight />
              </span>
            </div>
            <div className="amenities">
              {[
                [
                  Sun,
                  "Premium playing turf",
                  "A consistent surface. A better game.",
                ],
                [
                  Lightbulb,
                  "Stadium-style floodlights",
                  "Keep the innings going after sundown.",
                ],
                [
                  ShieldCheck,
                  "Fully enclosed nets",
                  "Big shots. A safe space to play.",
                ],
                [
                  Car,
                  "Easy parking & essentials",
                  "Park, hydrate, and get straight to the game.",
                ],
              ].map(([Icon, title, desc]) => (
                <div className="amenity" key={title}>
                  <span>
                    <Icon size={23} />
                  </span>
                  <div>
                    <h3>{title}</h3>
                    <p>{desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
        <section className="girls-banner" aria-label="Girls' sports">
          <div>
            <span className="overline">THIS TURF IS FOR EVERYONE</span>
            <h2>Girls play here.</h2>
            <p>
              We proudly support girls’ and women’s sports. Bring your school team, your college side or your friends
              for cricket or football, and the ground is yours.
            </p>
          </div>
          <div className="girls-actions">
            <button className="lime" onClick={book}>
              Book a slot <ArrowUpRight size={18} />
            </button>
            <button className="plain" onClick={openRequest}>
              Planning a team session or tournament? Send a request <ArrowRight size={14} />
            </button>
          </div>
        </section>
        <section id="pricing" className="section pricing">
          <div className="section-top">
            <div>
              <span className="overline">
                A LITTLE LESS PLANNING. A LOT MORE PLAY.
              </span>
              <h2>Pick your kind of innings.</h2>
            </div>
            <span className="muted">Happy hour every day, {HAPPY.hours}.</span>
          </div>
          <div className="rates">
            {RATES.map((r) => (
              <div key={r.name} className={r.happy ? "rate happy" : "rate"}>
                <span>{r.name}</span>
                <b>{rupees(r.rate)}</b> an hour
                <small>{r.hours}</small>
              </div>
            ))}
          </div>
          <div className="packages">
            {[
              [
                "The quick knock",
                "1 hour",
                60,
                "A little practice. A big refresh.",
              ],
              [
                "The classic innings",
                "1.5 hours",
                90,
                "More time for the whole squad to play.",
              ],
              [
                "The long game",
                "2 hours",
                120,
                "Settle in. There’s a match to be won.",
              ],
            ].map(([title, period, minutes, desc], i) => (
              <article
                className={i === 1 ? "package featured" : "package"}
                key={title}
              >
                {i === 1 && (
                  <span className="popular">THE SQUAD FAVOURITE</span>
                )}
                <span className="package-number">0{i + 1} /</span>
                <h3>{title}</h3>
                <p>{desc}</p>
                <div className="package-price">
                  <span>from </span>
                  {rupees(priceFor("12:00", minutes))} <span>/ {period}</span>
                  <small>
                    {rupees(priceFor("05:00", minutes))} mornings · {rupees(priceFor("17:00", minutes))} evenings
                  </small>
                </div>
                <button
                  className={i === 1 ? "green" : "outline"}
                  onClick={() => {
                    setDuration([60, 90, 120][i]);
                    setTime(null);
                    book();
                  }}
                >
                  Choose your slot <ArrowUpRight size={17} />
                </button>
              </article>
            ))}
          </div>
          <p className="pricing-note">
            The same prices for cricket and football. A game that runs across two rates pays each one for its share
            of the time. Your exact price is shown before you pay.
          </p>
        </section>
        <section id="how" className="section how">
          <div>
            <span className="overline">FROM GROUP CHAT TO GAME ON</span>
            <h2>
              Three steps.
              <br />
              Zero excuses.
            </h2>
            <a href="#booking">
              Get your squad together <ArrowUpRight size={17} />
            </a>
          </div>
          {[
            ["01", "Pick your slot", "Find a time that works for your team."],
            ["02", "Make it yours", "Book securely and get your confirmation."],
            [
              "03",
              "Show up. Play on.",
              "Bring the energy. We’ve got the rest.",
            ],
          ].map(([n, t, d]) => (
            <div className="step" key={n}>
              <span>{n}</span>
              <h3>{t}</h3>
              <p>{d}</p>
            </div>
          ))}
        </section>
        <section id="play" className="cta play">
          <div>
            <span className="overline">PADDED UP EARLY?</span>
            <h2>Play a Super Over while you wait.</h2>
            <p>
Bowl two overs, then chase the target, in 3D on your phone. Sign in
              to earn Turf Points you can use for money off your booking.
            </p>
          </div>
          <button className="lime" onClick={() => setGameOpen(true)}>
            Play now <ArrowUpRight size={20} />
          </button>
        </section>
        <section id="location" className="section location">
          <div>
            <span className="overline">CLOSER TO YOUR NEXT GREAT GAME</span>
            <h2>
              Sambalpur.
              <br />
              See you at the crease.
            </h2>
            <p>
              Your local game deserves a great home ground.
              <br />
              Sambalpur, Odisha, India
            </p>
            <span className="location-hours">
              <Clock size={18} /> Every day · 5:00 AM – 11:00 PM IST
            </span>
            <a
              className="green"
              href="https://www.google.com/maps/place/21%C2%B026'30.3%22N+83%C2%B057'35.9%22E/@21.4417534,83.9574013,17z/data=!3m1!4b1!4m4!3m3!8m2!3d21.4417534!4d83.9599762?hl=en&entry=ttu"
              target="_blank"
              rel="noreferrer"
            >
              Get directions <ArrowUpRight size={17} />
            </a>
            <small>21°26'30.3&quot;N, 83°57'35.9&quot;E</small>
          </div>
          <div className="map">
            <iframe
              title="Nigam's Turf location"
              src="https://maps.google.com/maps?ll=21.4417534%2C83.9599762&t=m&z=17&output=embed"
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
            />
            <a
              className="map-link"
              href="https://www.google.com/maps/place/21%C2%B026'30.3%22N+83%C2%B057'35.9%22E/@21.4417534,83.9574013,17z/data=!3m1!4b1!4m4!3m3!8m2!3d21.4417534!4d83.9599762?hl=en&entry=ttu"
              target="_blank"
              rel="noreferrer"
              aria-label="Open Nigam's Turf location in Google Maps"
            >
              <strong className="map-marker">
                <MapPin size={25} /> Nigam's Turf
              </strong>
              <span>
                <MapPin size={16} /> NIGAM'S TURF · OPEN IN MAPS
              </span>
            </a>
          </div>
        </section>
        <section className="section faq">
          <div>
            <span className="overline">BEFORE YOU TAKE GUARD</span>
            <h2>A few things to know.</h2>
          </div>
          <div>
            {[
              [
                "How do I book a turf slot?",
                "Choose a date, duration and available starting time. Enter your details, then complete secure payment. A booking is confirmed only after the server verifies payment.",
              ],
              [
                "Can I bring my own cricket or football equipment?",
                "Yes. Bring your own bats, balls, football and whatever else your squad needs for cricket or football. Check with the venue before you arrive about any equipment available to rent.",
              ],
              [
                "Can I cancel my booking?",
                "Bookings are not refunded. You can move a booking to another free slot if you ask at least 24 hours before it starts: call 8895388888 or email bookings@nigamsturf.com. If the venue has to cancel, you get a new slot or a full refund.",
              ],
              [
                "What happens if my payment fails?",
                "Your booking will not be confirmed. Any unpaid reservation expires after ten minutes. Check your booking status before trying again.",
              ],
            ].map(([q, a]) => (
              <details key={q}>
                <summary>
                  {q}
                  <span>+</span>
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>
        <section className="cta">
          <div>
            <span className="overline">
              THE GROUP CHAT HAS WAITED LONG ENOUGH.
            </span>
            <h2>See you on the turf.</h2>
          </div>
          <button className="lime" onClick={book}>
            Book your next innings <ArrowUpRight size={20} />
          </button>
        </section>
      </main>
      <footer>
        <a className="brand" href="#">
          <img
            className="brand-logo"
            src="/nigam-logo-small.webp"
            width="64"
            height="51"
            alt="Nigam Developers logo"
          />
          Nigam's Turf
        </a>
        <span>A little competition. A lot of connection.</span>
        <div>
          <button className="plain" onClick={() => open("bookings")}>
            My bookings
          </button>
        </div>
        <nav className="policies" aria-label="Policies">
          <a href="/contact/">Contact us</a>
          <a href="/terms/">Terms and conditions</a>
          <a href="/privacy/">Privacy policy</a>
          <a href="/refund-policy/">Cancellation and refund policy</a>
        </nav>
        <p>
          © {new Date().getFullYear()} Nigam's Turf · Sambalpur, Odisha{" "}
          <span className="footer-signoff">
            <span>Made for the love of the game.</span>
            <span className="powered-by" aria-label="Powered by Xolnet">
              <small>Powered by</small>
              <img src="/xolnet-small.webp" alt="Xolnet" width="74" height="74" loading="lazy" />
            </span>
          </span>
        </p>
      </footer>
      {scanOpen && <QrCheckin onFound={() => startCheckin(true)} onSkip={() => startCheckin(true)} onClose={() => setScanOpen(false)} />}
      {game && !isOwnerPage && (
        <GameTimer key={game.id} game={game} open={timerOpen} armed={timerArmed} onOpen={() => setTimerOpen(true)} onClose={() => setTimerOpen(false)} />
      )}
      {gameOpen && (
        <React.Suspense fallback={null}>
          <CricketGame
            onClose={() => setGameOpen(false)}
            onBook={() => {
              setGameOpen(false);
              book();
            }}
            account={{ signedIn: !!session, points }}
            onMatchEnd={awardPoints}
            onSignIn={() => {
              setGameOpen(false);
              open("login");
            }}
          />
        </React.Suspense>
      )}
      {modal && (
        <div
          className="modal-overlay"
          onClick={(e) => e.target === e.currentTarget && setModal(null)}
        >
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label={modal}
          >
            <button
              className="close plain"
              aria-label="Close dialog"
              onClick={() => setModal(null)}
            >
              <X />
            </button>
            {modal === "login" ? (
              <>
                <span className="overline">WELCOME TO THE SQUAD</span>
                <h2>Your next innings awaits.</h2>
                {!codeSent && (
                  <div className="login-tabs" role="tablist" aria-label="How to sign in">
                    <button type="button" role="tab" aria-selected={loginMode === "password"} className={loginMode === "password" ? "on" : ""} onClick={() => { setLoginMode("password"); setMessage(""); }}>
                      Email and password
                    </button>
                    <button type="button" role="tab" aria-selected={loginMode === "code"} className={loginMode === "code" ? "on" : ""} onClick={() => { setLoginMode("code"); setMessage(""); }}>
                      Verification code
                    </button>
                  </div>
                )}
                <p>
                  {codeSent
                    ? `Enter the verification code sent to ${authMethod === "phone" ? `+91 ${phone}` : email}.`
                    : loginMode === "password"
                      ? "Sign in with the email and password you set up."
                      : forgotPassword
                        ? "We'll send you a verification code. After you sign in, you can choose a new password."
                        : "First time here? Sign in with a verification code sent by email or SMS. You can set a password afterwards."}
                </p>
                {message && <p className={loginMode === "password" && !codeSent ? "notice" : "notice success"} role="status">{(loginMode !== "password" || codeSent) && <Check size={17} />} {message}</p>}
                {loginMode === "password" && !codeSent && (
                  <form onSubmit={passwordLogin}>
                    <label>
                      Email address
                      <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" />
                    </label>
                    <label>
                      Password
                      <input required type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
                    </label>
                    <button className="green" disabled={busy}>
                      {busy ? "Signing in…" : "Sign in"}
                      <ArrowRight size={17} />
                    </button>
                    <button type="button" className="plain" onClick={() => { setForgotPassword(true); setLoginMode("code"); setMessage(""); }}>
                      Forgot your password, or never set one?
                    </button>
                  </form>
                )}
                <form onSubmit={login} hidden={loginMode === "password" && !codeSent}>
                  {!codeSent && (
                    <>
                      <label>
                        Your name
                        <input
                          required
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          autoComplete="name"
                        />
                      </label>
                      <label>
                        Mobile number
                        <input
                          required
                          pattern="[6-9][0-9]{9}"
                          title="Enter a 10-digit Indian mobile number"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          autoComplete="tel"
                        />
                      </label>
                      <label>
                        Send verification code by
                        <select value={authMethod} onChange={(e) => { setAuthMethod(e.target.value); setMessage(""); }}>
                          <option value="email">Email</option>
                          <option value="phone">SMS to mobile</option>
                        </select>
                      </label>
                      <label>
                        {authMethod === "phone" ? "Email for booking confirmations" : "Email address"}
                        <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
                      </label>
                    </>
                  )}
                  {codeSent && (
                    <label>
                      Verification code
                      <input
                        required
                        inputMode="numeric"
                        pattern="[0-9]{6,8}"
                        value={code}
                        onChange={(e) =>
                          setCode(e.target.value.replace(/\D/g, "").slice(0, 8))
                        }
                        autoComplete="one-time-code"
                        autoFocus
                      />
                    </label>
                  )}
                  <button className="green" disabled={busy}>
                    {busy
                      ? codeSent
                        ? "Verifying…"
                        : "Sending…"
                      : codeSent
                        ? "Verify & sign in"
                        : "Send verification code"}
                    <ArrowRight size={17} />
                  </button>
                  {codeSent && (
                    <button
                      type="button"
                      className="plain"
                      onClick={() => {
                        setCode("");
                        setCodeSent(false);
                        setMessage("");
                      }}
                    >
                      Use different details
                    </button>
                  )}
                </form>
              </>
            ) : modal === "confirmation" ? (
              <>
                <span className="overline">BOOKING CONFIRMED</span>
                <h2>Your ground is ready.</h2>
                {message && <p className="notice success" role="status"><Check size={17} /> {message}</p>}
                {bookingConfirmation && <div className="booking-confirmation">
                  {bookingQr && <img src={bookingQr} alt={`Booking QR code for ${bookingConfirmation.reference}`} />}
                  <h3>{bookingConfirmation.reference}</h3>
                  <p><b>{bookingConfirmation.customer_name}</b></p>
                  <p>{bookingConfirmation.booking_date} · {String(bookingConfirmation.start_time).slice(0, 5)} IST · {bookingConfirmation.duration_minutes} minutes</p>
                  <p>Mobile: {bookingConfirmation.mobile}</p>
                  <strong>Paid ₹{((bookingConfirmation.amount_paise || 0) / 100).toLocaleString("en-IN")}</strong>
                  <small>Show this QR code at the turf. The owner can scan it to retrieve your booking.</small>
                </div>}
                <button className="green" onClick={() => { setModal(null); setMessage(""); }}>Done</button>
                <button className="plain" onClick={() => { setModal(null); setMessage(""); setGameOpen(true); }}>Play a Super Over while you wait</button>
              </>
            ) : modal === "set-password" ? (
              <>
                <span className="overline">SIGN IN FASTER NEXT TIME</span>
                <h2>{session?.user?.user_metadata?.has_password ? "Choose a new password." : "Set a password."}</h2>
                <p>Next time you can sign in with your email and this password, without waiting for a code.</p>
                <form onSubmit={savePassword}>
                  {/* lets password managers save the right account */}
                  <input type="email" value={session?.user?.email || ""} readOnly hidden autoComplete="username" />
                  <label>
                    New password
                    <input required type="password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
                  </label>
                  <label>
                    Type it again
                    <input required type="password" minLength={8} value={passwordAgain} onChange={(e) => setPasswordAgain(e.target.value)} autoComplete="new-password" />
                  </label>
                  <small>At least 8 characters.</small>
                  {message && <p className="notice" role="alert">{message}</p>}
                  <button className="green" disabled={busy}>
                    {busy ? "Saving…" : "Save password"}
                    <ArrowRight size={17} />
                  </button>
                  <button type="button" className="plain" onClick={() => { setModal(null); setMessage(""); setForgotPassword(false); }}>
                    Not now
                  </button>
                </form>
              </>
            ) : modal === "password-saved" ? (
              <>
                <span className="overline">ALL SET</span>
                <h2>Password saved.</h2>
                <p>Next time, choose “Email and password” to sign in. If you forget it, sign in with a verification code and set a new one.</p>
                <button className="green request-done" onClick={() => setModal(null)}>
                  Done
                </button>
              </>
            ) : modal === "checkin-problem" ? (
              <>
                <span className="overline">START YOUR GAME</span>
                <h2>We couldn't start your timer.</h2>
                <p className="notice" role="alert">{message}</p>
                <button className="green request-done" onClick={() => { setModal(null); book(); }}>
                  Book a slot <ArrowRight size={17} />
                </button>
              </>
            ) : modal === "request" ? (
              <>
                <span className="overline">SPECIAL REQUEST</span>
                <h2>{requestSent ? "Request sent." : "Tell us what you need."}</h2>
                {requestSent ? (
                  <>
                    <p>
                      Thank you. The venue will contact you on +91 {phone}. Your slot is not booked until they confirm
                      it.
                    </p>
                    <button className="green request-done" onClick={() => setModal(null)}>
                      Done
                    </button>
                  </>
                ) : (
                  <>
                    <p>For games longer than 2 hours, several slots, or times you can't see in the list.</p>
                    <form onSubmit={sendRequest}>
                      <label>
                        Your request
                        <textarea
                          required
                          minLength={5}
                          maxLength={1000}
                          rows={5}
                          value={request}
                          placeholder="For example: We need the turf for 4 hours on Saturday, from 4 PM to 8 PM."
                          onChange={(e) => setRequest(e.target.value)}
                        />
                      </label>
                      <label>
                        Preferred date (optional)
                        <input type="date" min={today()} value={requestDate} onChange={(e) => setRequestDate(e.target.value)} />
                      </label>
                      <label>
                        Full name
                        <input required value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
                      </label>
                      <label>
                        Mobile number
                        <input
                          required
                          type="tel"
                          pattern="[6-9][0-9]{9}"
                          title="Enter a 10-digit Indian mobile number"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          autoComplete="tel-national"
                        />
                      </label>
                      {message && <p className="notice" role="alert">{message}</p>}
                      <button className="green" disabled={busy}>
                        {busy ? "Sending…" : session ? "Send request" : "Sign in and send"}
                        <ArrowRight size={17} />
                      </button>
                      <small>This is a request, not a booking. No payment is taken.</small>
                    </form>
                  </>
                )}
              </>
            ) : modal === "checkout" ? (
              <>
                <span className="overline">MAKE IT A GAME</span>
                <h2>Your innings, reserved next.</h2>
                <div className="checkout-summary">
                  <b>Nigam's Turf</b>
                  <p>
                    {SPORTS[sport]} · {date} · {time?.start_time?.slice(0, 5)} IST · {duration} minutes
                  </p>
                  <strong>₹{(price - pointsToUse).toLocaleString("en-IN")}</strong>
                  {pointsToUse > 0 && (
                    <p>
                      ₹{price.toLocaleString("en-IN")} less ₹{pointsToUse} in Turf Points
                    </p>
                  )}
                  <small>
                    Final taxes and discounts are calculated securely at
                    checkout.
                  </small>
                </div>
                <form onSubmit={checkout}>
                  <label>
                    Full name
                    <input
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </label>
                  <label>
                    Mobile number
                    <input
                      required
                      pattern="[6-9][0-9]{9}"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      title="Enter a 10-digit Indian mobile number"
                    />
                  </label>
                  {maxPoints > 0 && (
                    <label className="points-toggle">
                      <input
                        type="checkbox"
                        checked={usePoints}
                        onChange={(e) => setUsePoints(e.target.checked)}
                      />
                      <span>
                        Use {maxPoints} Turf Points for ₹{maxPoints} off
                        <small>
                          You have {points.balance} points. A booking can take up to {points.max_percent}% off.
                        </small>
                      </span>
                    </label>
                  )}
                  <label>
                    Coupon code (optional)
                    <input
                      value={coupon}
                      onChange={(e) => setCoupon(e.target.value.toUpperCase())}
                    />
                  </label>
                  <button className="green" disabled={busy}>
                    {busy ? "Reserving…" : "Continue to secure payment"}
                    <ShieldCheck size={17} />
                  </button>
                  <small>
                    A reservation lasts 10 minutes. Payment is confirmed by the
                    server.
                  </small>
                </form>
              </>
            ) : (
              <>
                <span className="overline">
                  YOUR GAME PLAN
                </span>
                <h2>
                  My bookings
                </h2>
                {session && points && (
                  <p className="points-balance">
                    <Star size={15} /> {points.balance} Turf Points, worth ₹{points.balance} off bookings (up to {points.max_percent}% each). Earn more in the Super Over game.
                  </p>
                )}
                {!session ? (
                  <>
                    <p>
                      Sign in to access your bookings.
                    </p>
                    <button className="green" onClick={() => open("login")}>
                      Sign in <ArrowRight size={17} />
                    </button>
                  </>
                ) : (
                  <>
                    <div className="booking-list">
                      {!bookings.length ? (
                        <p>No bookings to display.</p>
                      ) : (
                        bookings.map((b) => (
                          <article key={b.id}>
                            <b>{b.reference || "Payment pending"}</b>
                            <p>
                              {SPORTS[b.sport] || "Cricket"} · {b.booking_date} · {String(b.start_time).slice(0, 5)} IST ·{" "}
                              {b.duration_minutes} minutes
                            </p>
                            <span>
                              {b.status} · ₹
                              {(b.amount_paise / 100).toLocaleString("en-IN")}
                            </span>
                            {b.status === "confirmed" && (
                              <button
                                className="outline"
                                disabled={busy}
                                onClick={() => cancel(b)}
                              >
                                Request cancellation
                              </button>
                            )}
                          </article>
                        ))
                      )}
                    </div>
                    {session.user.email && (
                      <button className="plain account-link" onClick={() => { setPassword(""); setPasswordAgain(""); setMessage(""); setModal("set-password"); }}>
                        {session.user.user_metadata?.has_password ? "Change password" : "Set a password"}
                      </button>
                    )}
                    <button
                      className="plain"
                      onClick={async () => {
                        await db.auth.signOut();
                        setModal(null);
                      }}
                    >
                      Sign out
                    </button>
                  </>
                )}
              </>
            )}
            {message && !["login", "confirmation", "request", "checkin-problem", "set-password", "password-saved"].includes(modal) && (
              <p className="notice" role="status">
                {message}
              </p>
            )}
          </section>
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
