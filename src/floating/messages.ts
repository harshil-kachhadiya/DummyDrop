/** Storage key for the remembered position of the floating window. */
export const FLOATING_POSITION_KEY = 'dd:floating';

export type FloatingCommandName = 'peek' | 'close' | 'collapse' | 'toggle';

/** Sent from the embedded UI (an extension page) to the shell, via `tabs.sendMessage`. */
export interface FloatingCommand {
  dd: 'floating';
  cmd: FloatingCommandName;
  on?: boolean;
}

export function isFloatingCommand(v: unknown): v is FloatingCommand {
  if (typeof v !== 'object' || v === null) return false;
  const m = v as Partial<FloatingCommand>;
  return m.dd === 'floating' && (m.cmd === 'peek' || m.cmd === 'close' || m.cmd === 'collapse' || m.cmd === 'toggle');
}

/** Asked by the embedded UI to learn which tab hosts it. */
export interface WhoAmIRequest {
  dd: 'whoami';
}
export interface WhoAmIReply {
  id?: number;
  windowId?: number;
  url?: string;
}
export const isWhoAmI = (v: unknown): v is WhoAmIRequest =>
  typeof v === 'object' && v !== null && (v as WhoAmIRequest).dd === 'whoami';
