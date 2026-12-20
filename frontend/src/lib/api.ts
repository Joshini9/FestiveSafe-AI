import type {
  ActorRole,
  AuthUser,
  EventMemberOption,
  EventRecord,
  EventStatus,
  GeneratedQrResponse,
  HealthResponse,
  IncidentCategory,
  IncidentDetail,
  IncidentHistoryRecord,
  IncidentLinkAction,
  IncidentListItem,
  IncidentStatus,
  LocalDevUserOption,
  Priority,
  PublicQrValidationResult,
  PublicReportConfirmation,
  PublicStatusResult,
  ResponderAssignmentView,
  ResponderRecord,
  ResponderStatus,
  ZoneRecord,
  ZoneType,
} from "./types";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:3001";

const TOKEN_STORAGE_KEY = "festivesafe_auth_token";

export function getAuthToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setAuthToken(token: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
}

export function clearAuthToken(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(TOKEN_STORAGE_KEY);
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Array<{ path: string; message: string }>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Array<{ path: string; message: string }>
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request<T>(
  path: string,
  init?: RequestInit,
  options?: { skipAuth?: boolean }
): Promise<T> {
  const token = !options?.skipAuth ? getAuthToken() : null;
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(init?.headers ?? {}),
      },
      cache: "no-store",
    });
  } catch {
    throw new ApiError(
      0,
      "NETWORK_ERROR",
      "Unable to reach the FestiveSafe API server. Please check your connection or ensure the backend is running."
    );
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok) {
    const errObj = (body as {
      error?: {
        code?: string;
        message?: string;
        details?: Array<{ path: string; message: string }>;
      };
    } | null)?.error;
    throw new ApiError(
      response.status,
      errObj?.code ?? "API_ERROR",
      errObj?.message ?? `Request failed with status ${response.status}`,
      errObj?.details
    );
  }

  return body as T;
}

export async function getHealth(): Promise<HealthResponse> {
  return request<HealthResponse>("/health", undefined, { skipAuth: true });
}

export async function getAuthMe(): Promise<{
  authenticated: true;
  user: AuthUser;
}> {
  return request("/auth/me");
}

export async function listLocalUsers(): Promise<{
  auth_mode: "local_dev";
  users: LocalDevUserOption[];
}> {
  return request("/auth/local/users", undefined, { skipAuth: true });
}

export async function loginLocalUser(userId: string): Promise<{
  token: string;
  expires_at: string;
  user: AuthUser;
}> {
  return request(
    "/auth/local/login",
    {
      method: "POST",
      body: JSON.stringify({ user_id: userId }),
    },
    { skipAuth: true }
  );
}

export async function loginCognitoUser(
  email: string,
  password: string
): Promise<string> {
  const clientId = process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID;
  const region = process.env.NEXT_PUBLIC_COGNITO_REGION || "ap-south-1";
  if (!clientId) {
    throw new ApiError(
      400,
      "COGNITO_NOT_CONFIGURED",
      "Cognito Client ID is not configured in this environment."
    );
  }
  let res: Response;
  try {
    res = await fetch(
      `https://cognito-idp.${region}.amazonaws.com/`,
      {
        method: "POST",
        headers: {
          "content-type": "application/x-amz-json-1.1",
          "x-amz-target": "AWSCognitoIdentityProviderService.InitiateAuth",
        },
        body: JSON.stringify({
          AuthFlow: "USER_PASSWORD_AUTH",
          ClientId: clientId,
          AuthParameters: {
            USERNAME: email.trim(),
            PASSWORD: password,
          },
        }),
      }
    );
  } catch {
    throw new ApiError(
      0,
      "COGNITO_NETWORK_ERROR",
      "Unable to reach Amazon Cognito authentication service."
    );
  }
  const data = (await res.json().catch(() => ({}))) as {
    AuthenticationResult?: { AccessToken?: string };
    ChallengeName?: string;
    message?: string;
  };
  if (!res.ok) {
    throw new ApiError(
      res.status,
      "COGNITO_AUTH_FAILED",
      data.message || "Invalid email or password"
    );
  }
  if (data.ChallengeName) {
    throw new ApiError(
      400,
      "COGNITO_CHALLENGE_REQUIRED",
      `Cognito requires challenge completion (${data.ChallengeName}). Please complete setup via AWS Cognito.`
    );
  }
  const accessToken = data.AuthenticationResult?.AccessToken;
  if (!accessToken) {
    throw new ApiError(
      500,
      "MISSING_ACCESS_TOKEN",
      "Cognito did not return an access token."
    );
  }
  return accessToken;
}

export async function listEvents(): Promise<EventRecord[]> {
  const res = await request<{ events: EventRecord[] }>("/events");
  return res.events;
}

export async function createEvent(input: {
  name: string;
  description: string;
  venue: string;
  start_at: string;
  end_at: string;
  timezone: string;
  status: EventStatus;
}): Promise<EventRecord> {
  const res = await request<{ event: EventRecord }>("/events", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return res.event;
}

export async function updateEventStatus(
  eventId: string,
  status: EventStatus
): Promise<EventRecord> {
  const res = await request<{ event: EventRecord }>(
    `/events/${encodeURIComponent(eventId)}`,
    {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }
  );
  return res.event;
}

export async function updateEvent(
  eventId: string,
  input: Partial<{
    name: string;
    description: string;
    venue: string;
    start_at: string;
    end_at: string;
    timezone: string;
    status: EventStatus;
  }>
): Promise<EventRecord> {
  const res = await request<{ event: EventRecord }>(
    `/events/${encodeURIComponent(eventId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    }
  );
  return res.event;
}

export async function listEventMembers(
  eventId: string
): Promise<EventMemberOption[]> {
  const res = await request<{ members: EventMemberOption[] }>(
    `/events/${encodeURIComponent(eventId)}/members`
  );
  return res.members;
}

export async function grantEventMember(
  eventId: string,
  userId: string
): Promise<void> {
  await request(`/events/${encodeURIComponent(eventId)}/members`, {
    method: "POST",
    body: JSON.stringify({ user_id: userId }),
  });
}

export async function listZones(eventId: string): Promise<ZoneRecord[]> {
  const res = await request<{ zones: ZoneRecord[] }>(
    `/events/${encodeURIComponent(eventId)}/zones`
  );
  return res.zones;
}

export async function createZone(
  eventId: string,
  input: {
    name: string;
    description: string;
    zone_type: ZoneType;
    map_position?: { x: number; y: number };
    is_active: boolean;
  }
): Promise<ZoneRecord> {
  const res = await request<{ zone: ZoneRecord }>(
    `/events/${encodeURIComponent(eventId)}/zones`,
    {
      method: "POST",
      body: JSON.stringify(input),
    }
  );
  return res.zone;
}

export async function toggleZoneActive(
  eventId: string,
  zoneId: string,
  is_active: boolean
): Promise<ZoneRecord> {
  const res = await request<{ zone: ZoneRecord }>(
    `/events/${encodeURIComponent(eventId)}/zones/${encodeURIComponent(zoneId)}`,
    {
      method: "PATCH",
      body: JSON.stringify({ is_active }),
    }
  );
  return res.zone;
}

export async function updateZone(
  eventId: string,
  zoneId: string,
  input: Partial<{
    name: string;
    description: string;
    zone_type: ZoneType;
    map_position: { x: number; y: number };
    is_active: boolean;
  }>
): Promise<ZoneRecord> {
  const res = await request<{ zone: ZoneRecord }>(
    `/events/${encodeURIComponent(eventId)}/zones/${encodeURIComponent(zoneId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    }
  );
  return res.zone;
}

export async function generateQr(
  eventId: string,
  zoneId?: string
): Promise<GeneratedQrResponse> {
  return request<GeneratedQrResponse>(
    `/events/${encodeURIComponent(eventId)}/qr`,
    {
      method: "POST",
      body: JSON.stringify(zoneId ? { zone_id: zoneId } : {}),
    }
  );
}

export async function validateQrToken(
  token: string
): Promise<PublicQrValidationResult> {
  return request<PublicQrValidationResult>(
    `/public/qr/${encodeURIComponent(token)}`,
    undefined,
    { skipAuth: true }
  );
}

export async function requestUploadUrl(input: {
  event_id: string;
  content_type: "image/jpeg" | "image/png" | "image/webp";
  file_size_bytes: number;
}): Promise<{ upload_url: string; media_key: string; expires_in_seconds: number }> {
  return request(
    "/public/reports/upload-url",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
    { skipAuth: true }
  );
}

export async function uploadFileToPresignedUrl(
  uploadUrl: string,
  file: File
): Promise<void> {
  let res: Response;
  try {
    res = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "content-type": file.type },
      body: file,
    });
  } catch {
    throw new ApiError(0, "UPLOAD_NETWORK_ERROR", "Failed to upload photograph");
  }
  if (!res.ok) {
    throw new ApiError(
      res.status,
      "UPLOAD_FAILED",
      `Photograph upload failed (${res.status})`
    );
  }
}

export async function submitPublicReport(input: {
  qr_token: string;
  zone_id: string;
  category: IncidentCategory;
  description: string;
  anonymous: boolean;
  consent_acknowledged: true;
  media_keys: string[];
  client_submission_id?: string;
}): Promise<PublicReportConfirmation> {
  return request<PublicReportConfirmation>(
    "/public/reports",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
    { skipAuth: true }
  );
}

export async function getPublicStatus(
  referenceCode: string
): Promise<PublicStatusResult> {
  return request<PublicStatusResult>(
    `/public/status/${encodeURIComponent(referenceCode.trim())}`,
    undefined,
    { skipAuth: true }
  );
}

export async function listIncidents(
  eventId: string,
  filters?: {
    status?: IncidentStatus;
    category?: IncidentCategory;
    priority?: Priority;
    zone_id?: string;
    search?: string;
  }
): Promise<{
  event: { event_id: string; name: string; timezone: string };
  incidents: IncidentListItem[];
}> {
  const params = new URLSearchParams();
  if (filters?.status) params.set("status", filters.status);
  if (filters?.category) params.set("category", filters.category);
  if (filters?.priority) params.set("priority", filters.priority);
  if (filters?.zone_id) params.set("zone_id", filters.zone_id);
  if (filters?.search) params.set("search", filters.search);
  const qs = params.toString();
  return request(
    `/events/${encodeURIComponent(eventId)}/incidents${qs ? `?${qs}` : ""}`
  );
}

export async function getIncidentDetail(
  incidentId: string
): Promise<IncidentDetail> {
  return request<IncidentDetail>(
    `/incidents/${encodeURIComponent(incidentId)}`
  );
}

export async function transitionIncidentStatus(
  incidentId: string,
  input: {
    status: IncidentStatus;
    expected_version: number;
    reason?: string;
    note?: string;
  }
): Promise<IncidentDetail> {
  return request<IncidentDetail>(
    `/incidents/${encodeURIComponent(incidentId)}/status`,
    {
      method: "POST",
      body: JSON.stringify(input),
    }
  );
}

export async function updateIncidentPriority(
  incidentId: string,
  input: {
    priority: Priority;
    expected_version: number;
    note?: string;
  }
): Promise<IncidentDetail> {
  return request<IncidentDetail>(
    `/incidents/${encodeURIComponent(incidentId)}/priority`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    }
  );
}

export async function addCoordinatorNote(
  incidentId: string,
  input: {
    note: string;
    expected_version: number;
  }
): Promise<IncidentDetail> {
  return request<IncidentDetail>(
    `/incidents/${encodeURIComponent(incidentId)}/notes`,
    {
      method: "POST",
      body: JSON.stringify(input),
    }
  );
}

export async function listResponders(
  eventId: string
): Promise<ResponderRecord[]> {
  const res = await request<{ responders: ResponderRecord[] }>(
    `/events/${encodeURIComponent(eventId)}/responders`
  );
  return res.responders;
}

export async function createResponder(
  eventId: string,
  input: { name: string; contact: string; status: ResponderStatus }
): Promise<ResponderRecord> {
  const res = await request<{ responder: ResponderRecord }>(
    `/events/${encodeURIComponent(eventId)}/responders`,
    {
      method: "POST",
      body: JSON.stringify(input),
    }
  );
  return res.responder;
}

export async function updateResponderStatus(
  responderId: string,
  status: ResponderStatus
): Promise<ResponderRecord> {
  const res = await request<{ responder: ResponderRecord }>(
    `/responders/${encodeURIComponent(responderId)}/status`,
    {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }
  );
  return res.responder;
}

export async function assignIncident(
  incidentId: string,
  input: {
    responder_id: string;
    expected_version: number;
    acknowledgement_deadline_minutes?: number;
    note?: string;
  }
): Promise<IncidentDetail> {
  return request<IncidentDetail>(
    `/incidents/${encodeURIComponent(incidentId)}/assign`,
    {
      method: "POST",
      body: JSON.stringify(input),
    }
  );
}

export async function reviewAssignmentCompletion(
  incidentId: string,
  input: {
    assignment_id: string;
    decision: "APPROVE" | "REJECT";
    expected_version: number;
    note?: string;
  }
): Promise<IncidentDetail> {
  return request<IncidentDetail>(
    `/incidents/${encodeURIComponent(incidentId)}/review-completion`,
    {
      method: "POST",
      body: JSON.stringify(input),
    }
  );
}

export async function getResponderDashboard(
  responderId: string
): Promise<{
  responder: ResponderRecord | null;
  assignments: ResponderAssignmentView[];
}> {
  return request<{
    responder?: ResponderRecord | null;
    assignments: ResponderAssignmentView[];
  }>(`/responders/${encodeURIComponent(responderId)}/assignments`).then((r) => ({
    responder: r.responder ?? null,
    assignments: r.assignments,
  }));
}

export async function getResponderIncidents(
  responderId: string
): Promise<Array<IncidentDetail & { event_name: string }>> {
  const result = await request<{
    incidents: Array<IncidentDetail & { event_name: string }>;
  }>(`/responders/${encodeURIComponent(responderId)}/incidents`);
  return result.incidents;
}

export async function listResponderAssignments(
  responderId: string
): Promise<ResponderAssignmentView[]> {
  const res = await getResponderDashboard(responderId);
  return res.assignments;
}

export async function acknowledgeAssignment(
  assignmentId: string
): Promise<ResponderAssignmentView> {
  return request<ResponderAssignmentView>(
    `/assignments/${encodeURIComponent(assignmentId)}/acknowledge`,
    { method: "POST" }
  );
}

export async function startAssignmentWork(
  assignmentId: string
): Promise<ResponderAssignmentView> {
  return request<ResponderAssignmentView>(
    `/assignments/${encodeURIComponent(assignmentId)}/start`,
    { method: "POST" }
  );
}

export async function submitAssignmentCompletion(
  assignmentId: string,
  resolution_notes: string
): Promise<ResponderAssignmentView> {
  return request<ResponderAssignmentView>(
    `/assignments/${encodeURIComponent(assignmentId)}/complete`,
    {
      method: "POST",
      body: JSON.stringify({ resolution_notes }),
    }
  );
}

export async function listEventAuditHistory(
  eventId: string,
  filters?: {
    action?: string;
    actor_id?: string;
    actor_role?: ActorRole;
    incident_id?: string;
    from?: string;
    to?: string;
  }
): Promise<{
  event: { event_id: string; name: string; timezone: string };
  history: IncidentHistoryRecord[];
}> {
  const params = new URLSearchParams();
  if (filters?.action) params.set("action", filters.action);
  if (filters?.actor_id) params.set("actor_id", filters.actor_id);
  if (filters?.actor_role) params.set("actor_role", filters.actor_role);
  if (filters?.incident_id) params.set("incident_id", filters.incident_id);
  if (filters?.from) params.set("from", filters.from);
  if (filters?.to) params.set("to", filters.to);
  const qs = params.toString();
  return request(
    `/events/${encodeURIComponent(eventId)}/audit${qs ? `?${qs}` : ""}`
  );
}

export async function reviewAiAnalysis(
  incidentId: string,
  input: {
    decision: "ACCEPT" | "MODIFY" | "REJECT";
    expected_version: number;
    category?: IncidentCategory;
    priority?: Priority;
    note?: string;
  }
): Promise<IncidentDetail> {
  return request<IncidentDetail>(
    `/incidents/${encodeURIComponent(incidentId)}/ai-review`,
    {
      method: "POST",
      body: JSON.stringify(input),
    }
  );
}

export async function retryAiAnalysis(
  incidentId: string
): Promise<IncidentDetail> {
  return request<IncidentDetail>(
    `/incidents/${encodeURIComponent(incidentId)}/ai-retry`,
    { method: "POST" }
  );
}

export async function linkOrSeparateIncident(
  incidentId: string,
  input: {
    target_incident_id: string;
    relationship_type: IncidentLinkAction;
    expected_version: number;
    note?: string;
  }
): Promise<IncidentDetail> {
  return request<IncidentDetail>(
    `/incidents/${encodeURIComponent(incidentId)}/links`,
    {
      method: "POST",
      body: JSON.stringify(input),
    }
  );
}

export function getLocalMediaPreviewUrl(mediaKey: string): string {
  return `${API_BASE_URL}/local-uploads/${encodeURIComponent(mediaKey)}`;
}
