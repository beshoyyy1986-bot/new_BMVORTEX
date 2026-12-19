import { useEffect, useRef } from "react";

const SITE_KEY = "0x4AAAAAAGaTeThe603m6r_b";

export default function TurnstileWidget({ action, onToken, onError }) {
  const containerRef = useRef(null);
  const widgetIdRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    let timer;

    const render = () => {
      if (cancelled || !containerRef.current || !window.turnstile) return false;
      containerRef.current.innerHTML = "";
      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: SITE_KEY,
        action,
        theme: "auto",
        callback: (token) => onToken(token),
        "expired-callback": () => onToken(""),
        "error-callback": () => {
          onToken("");
          onError?.("Turnstile could not verify this request. Please try again.");
        },
      });
      return true;
    };

    if (!render()) timer = window.setInterval(() => render() && window.clearInterval(timer), 100);
    return () => {
      cancelled = true;
      if (timer) window.clearInterval(timer);
      if (widgetIdRef.current !== null && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [action, onError, onToken]);

  return <div ref={containerRef} className="mb-4 min-h-[65px]" aria-label="Security verification" />;
}
