export function fixedClock(instant) {
  const timestamp = new Date(instant).getTime();
  return () => new Date(timestamp);
}
