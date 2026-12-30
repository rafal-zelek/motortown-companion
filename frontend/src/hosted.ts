/**
 * The static website has no Companion behind it: no launcher, no telemetry, no
 * destinations. The build decides, so nothing has to be asked at run time.
 */
export const hosted = import.meta.env.MODE === "static";
