import { useEffect, useState } from "react";

const parse = () => Object.fromEntries(new URLSearchParams(window.location.hash.slice(1)));

export function useHashRoute() {
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const onChange = () => {
      setRoute(parse());
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}

export const routeHref = (params) => (params ? `#${new URLSearchParams(params)}` : "#");

export function navigate(params) {
  if (params) {
    window.location.hash = new URLSearchParams(params).toString();
  } else {
    window.history.pushState(null, "", window.location.pathname + window.location.search);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  }
}
