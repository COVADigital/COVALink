"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/** Greets by the visitor's own clock, which the server doesn't know. */
export function Greeting({ name }: { name: string }) {
  const hour = useSyncExternalStore(subscribe, () => new Date().getHours(), () => null);
  return (
    <>
      {hour === null ? "Welcome" : hour < 5 || hour >= 18 ? "Good evening" : hour < 12 ? "Good morning" : "Good afternoon"}, {name}
    </>
  );
}
