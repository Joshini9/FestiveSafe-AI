export const AUTHENTICATED_ROLES = [
  "EVENT_ADMIN",
  "COORDINATOR",
  "RESPONDER",
] as const;
export type AuthenticatedRole = (typeof AUTHENTICATED_ROLES)[number];

export interface AuthContext {
  user_id: string;
  email?: string;
  display_name: string;
  role: AuthenticatedRole;
  assigned_event_ids: string[];
  responder_id?: string;
  auth_mode: "cognito" | "local_dev";
}

export interface LocalUserRecord {
  user_id: string;
  email: string;
  display_name: string;
  role: AuthenticatedRole;
  assigned_event_ids: string[];
  responder_id?: string;
}

export class AuthError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = "AuthError";
    this.statusCode = statusCode;
    this.code = code;
  }
}
