export interface RegionConfig {
  id: string;
  name: string;
  flag: string;
  wsUrl: string;
  httpUrl: string;
}

/** Single-region by default: the client talks to the server that served it.
 *  For multi-region deployments, return one entry per server here. */
export function getRegions(): RegionConfig[] {
  const wsProto = location.protocol === "https:" ? "wss:" : "ws:";
  const host = location.host; // includes port
  const isDev = location.port === "5173" || location.port === "5174" || location.port === "3000";
  return [
    {
      id: "local",
      name: isDev ? "Local" : "Main",
      flag: isDev ? "DEV" : "GO",
      wsUrl: `${wsProto}//${host}/ws`,
      httpUrl: `${location.protocol}//${host}`,
    },
  ];
}

export const PING_THRESHOLD_MS = 160;
