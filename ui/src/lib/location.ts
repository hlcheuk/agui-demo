"use client";

import { useCallback, useEffect, useState } from "react";

export type LocationStatus = "locating" | "granted" | "denied" | "unsupported";
export type Coords = { latitude: number; longitude: number; accuracy: number };

const supported = () => typeof navigator !== "undefined" && !!navigator.geolocation;

/** The user's GPS position. Asks for permission as soon as the app starts. */
export function useUserLocation() {
  const [status, setStatus] = useState<LocationStatus>("locating");
  const [coords, setCoords] = useState<Coords | null>(null);

  const locate = useCallback(() => {
    if (!supported()) {
      setStatus("unsupported");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        setCoords({ latitude, longitude, accuracy });
        setStatus("granted");
      },
      () => setStatus("denied"),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  }, []);

  // Ask on start; the browser shows its permission prompt.
  useEffect(() => {
    queueMicrotask(locate);
  }, [locate]);

  /** Retry, e.g. after the user allowed location in the browser settings. */
  const request = useCallback(() => {
    setStatus("locating");
    locate();
  }, [locate]);

  return { status, coords, request };
}

/** How the position is described to the agent (AG-UI context "user_location"). */
export function describeLocation(coords: Coords | null): string {
  if (!coords) return "unknown (the user has not shared their location)";
  const { latitude, longitude, accuracy } = coords;
  return `latitude ${latitude.toFixed(6)}, longitude ${longitude.toFixed(6)} (accuracy ±${Math.round(accuracy)} m)`;
}
