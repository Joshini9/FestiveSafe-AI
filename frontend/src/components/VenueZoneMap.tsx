"use client";

import {
  Cross,
  DoorOpen,
  MapPin,
  ShieldAlert,
} from "lucide-react";
import { useState } from "react";
import type { IncidentListItem, Priority, ZoneRecord } from "@/lib/types";

interface VenueZoneMapProps {
  eventName: string;
  zones: ZoneRecord[];
  incidents: IncidentListItem[];
  onSelectIncident: (incidentId: string) => void;
}

const PRIORITY_RANK: Record<Priority, number> = {
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4,
};

const ACTIVE_STATUSES = new Set([
  "RECEIVED",
  "UNDER_REVIEW",
  "VERIFIED",
  "ASSIGNED",
  "IN_PROGRESS",
]);

function getHighestPriority(list: IncidentListItem[]): Priority | null {
  let best: Priority | null = null;
  for (const inc of list) {
    if (!best || PRIORITY_RANK[inc.priority] > PRIORITY_RANK[best]) {
      best = inc.priority;
    }
  }
  return best;
}

export function VenueZoneMap({
  eventName,
  zones,
  incidents,
  onSelectIncident,
}: VenueZoneMapProps) {
  const mappedZones = zones.filter(
    (z) =>
      z.map_position &&
      typeof z.map_position.x === "number" &&
      typeof z.map_position.y === "number"
  );
  const unmappedZones = zones.filter(
    (z) =>
      !z.map_position ||
      typeof z.map_position.x !== "number" ||
      typeof z.map_position.y !== "number"
  );

  const [selectedZoneId, setSelectedZoneId] = useState<string>(
    zones[0]?.zone_id ?? ""
  );

  const activeZoneId = zones.some((z) => z.zone_id === selectedZoneId)
    ? selectedZoneId
    : zones[0]?.zone_id ?? "";

  const incidentsByZone = new Map<string, IncidentListItem[]>();
  for (const inc of incidents) {
    const list = incidentsByZone.get(inc.zone_id) ?? [];
    list.push(inc);
    incidentsByZone.set(inc.zone_id, list);
  }

  const selectedZone = zones.find((z) => z.zone_id === activeZoneId) ?? null;
  const selectedIncidents = selectedZone
    ? incidentsByZone.get(selectedZone.zone_id) ?? []
    : [];

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Left: Static Venue Map Canvas or Fallback Directory */}
      <div className="lg:col-span-7 space-y-4">
        <div className="rounded-2xl border border-[#E7DCC8] bg-white p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#24142F]">
                {eventName} — Venue Zone Map &amp; Incident Clusters
              </h2>
              <p className="text-xs text-[#756B78]">
                Static coordinate map (no external map API). Click a zone marker
                to inspect reported incidents.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 text-[11px] font-medium">
              <span className="inline-flex items-center gap-1 rounded-full bg-[#16866A]/15 border border-[#16866A]/35 px-2.5 py-0.5 text-[#16866A]">
                <Cross className="w-3 h-3" /> Medical Aid
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#F5A623]/20 border border-[#D98216]/40 px-2.5 py-0.5 text-[#24142F]">
                <DoorOpen className="w-3 h-3 text-[#D98216]" /> Emergency Exit
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#24142F] px-2.5 py-0.5 text-[#FFF8ED]">
                <MapPin className="w-3 h-3 text-[#F5A623]" /> Standard Zone
              </span>
            </div>
          </div>

          {mappedZones.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D98216]/50 bg-[#FFF8ED] p-6 text-center text-xs text-[#756B78] space-y-1">
              <p className="font-bold text-[#24142F]">
                No map coordinates configured for this event&apos;s zones yet.
              </p>
              <p>
                Showing the fallback zone list below. Event Administrators can
                assign X/Y map positions on the Events &amp; QR page.
              </p>
            </div>
          ) : (
            <div
              className="relative w-full h-80 sm:h-96 rounded-2xl border border-[#E7DCC8] bg-[#FFF8ED] overflow-hidden"
              style={{
                backgroundImage:
                  "linear-gradient(to right, rgba(36,20,47,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(36,20,47,0.08) 1px, transparent 1px)",
                backgroundSize: "10% 10%",
              }}
            >
              <div className="absolute top-2.5 left-3 text-[10px] font-bold uppercase tracking-wider text-[#756B78]">
                Venue Grounds (0–100% Grid)
              </div>

              {mappedZones.map((zone) => {
                const pos = zone.map_position!;
                const zoneIncidents = incidentsByZone.get(zone.zone_id) ?? [];
                const activeCount = zoneIncidents.filter((i) =>
                  ACTIVE_STATUSES.has(i.status)
                ).length;
                const highest = getHighestPriority(
                  zoneIncidents.filter((i) => ACTIVE_STATUSES.has(i.status))
                );
                const isSelected = zone.zone_id === activeZoneId;

                const markerTone =
                  zone.zone_type === "MEDICAL_AID"
                    ? "bg-[#16866A] text-white border-[#FFF8ED]"
                    : zone.zone_type === "EMERGENCY_EXIT"
                      ? "bg-[#F5A623] text-[#191820] border-[#FFF8ED]"
                      : "bg-[#24142F] text-[#F5A623] border-[#FFF8ED]";

                const clusterTone =
                  highest === "CRITICAL" || highest === "HIGH"
                    ? "bg-[#E65C52] text-white"
                    : "bg-[#191820] text-[#F5A623]";

                return (
                  <button
                    key={zone.zone_id}
                    type="button"
                    onClick={() => setSelectedZoneId(zone.zone_id)}
                    style={{
                      left: `${Math.min(92, Math.max(8, pos.x))}%`,
                      top: `${Math.min(90, Math.max(10, pos.y))}%`,
                    }}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 group flex flex-col items-center focus:outline-none ${
                      isSelected ? "z-20 scale-110" : "z-10 hover:scale-105"
                    } transition-transform`}
                  >
                    <div className="relative">
                      <span
                        className={`inline-flex h-9 w-9 items-center justify-center rounded-full border-2 shadow-md ${markerTone} ${
                          !zone.is_active ? "opacity-50" : ""
                        } ${isSelected ? "ring-4 ring-[#F5A623]/60" : ""}`}
                      >
                        {zone.zone_type === "MEDICAL_AID" ? (
                          <Cross className="w-4 h-4" />
                        ) : zone.zone_type === "EMERGENCY_EXIT" ? (
                          <DoorOpen className="w-4 h-4" />
                        ) : (
                          <MapPin className="w-4 h-4" />
                        )}
                      </span>
                      {zoneIncidents.length > 0 && (
                        <span
                          className={`absolute -top-2 -right-2 min-w-[20px] h-5 px-1 rounded-full text-[10px] font-bold flex items-center justify-center shadow ${clusterTone}`}
                          title={`${activeCount} active / ${zoneIncidents.length} total`}
                        >
                          {activeCount > 0 ? activeCount : zoneIncidents.length}
                        </span>
                      )}
                    </div>
                    <span
                      className={`mt-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold shadow-sm whitespace-nowrap ${
                        isSelected
                          ? "bg-[#24142F] text-[#F5A623]"
                          : "bg-white/95 text-[#24142F] border border-[#E7DCC8]"
                      }`}
                    >
                      {zone.name}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Fallback & Summary Directory */}
          <div className="space-y-2 pt-2 border-t border-[#E7DCC8]">
            <div className="text-xs font-bold uppercase tracking-wider text-[#756B78]">
              {mappedZones.length === 0
                ? `Fallback Zone Directory (${zones.length})`
                : unmappedZones.length > 0
                  ? `All Zones (${zones.length} · ${unmappedZones.length} without coordinates)`
                  : `All Venue Zones (${zones.length})`}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {zones.map((z) => {
                const list = incidentsByZone.get(z.zone_id) ?? [];
                const activeCount = list.filter((i) =>
                  ACTIVE_STATUSES.has(i.status)
                ).length;
                const isSelected = z.zone_id === activeZoneId;
                return (
                  <button
                    key={z.zone_id}
                    type="button"
                    onClick={() => setSelectedZoneId(z.zone_id)}
                    className={`text-left rounded-xl border p-3 text-xs transition-colors flex items-center justify-between gap-2 ${
                      isSelected
                        ? "border-[#D98216] bg-[#FFF8ED]"
                        : "border-[#E7DCC8] hover:bg-[#FFF8ED]/60"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#24142F] truncate">
                        {z.name}
                      </div>
                      <div className="text-[11px] text-[#756B78]">
                        {z.zone_type}
                        {z.map_position
                          ? ` · (${z.map_position.x}%, ${z.map_position.y}%)`
                          : " · No coords"}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                        activeCount > 0
                          ? "bg-[#E65C52]/15 text-[#E65C52]"
                          : "bg-[#FFF8ED] text-[#756B78] border border-[#E7DCC8]"
                      }`}
                    >
                      {activeCount} active / {list.length}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Right: Selected Zone Cluster Detail */}
      <div className="lg:col-span-5">
        <div className="rounded-2xl border border-[#E7DCC8] bg-white p-5 shadow-sm space-y-4">
          {!selectedZone ? (
            <p className="text-sm text-[#756B78] text-center py-10">
              No zones available for this event.
            </p>
          ) : (
            <>
              <div className="border-b border-[#E7DCC8] pb-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-[#24142F]">
                    {selectedZone.name}
                  </h3>
                  <span className="rounded-md bg-[#24142F] px-2 py-0.5 text-[11px] font-semibold text-[#F5A623]">
                    {selectedZone.zone_type}
                  </span>
                </div>
                {selectedZone.description && (
                  <p className="text-xs text-[#756B78] mt-1">
                    {selectedZone.description}
                  </p>
                )}
              </div>

              {selectedIncidents.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#756B78]">
                  No incidents reported in this zone.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[420px] overflow-y-auto">
                  {selectedIncidents.map((inc) => (
                    <div
                      key={inc.incident_id}
                      className="rounded-xl border border-[#E7DCC8] bg-[#FFF8ED]/40 p-3 text-xs space-y-1.5 hover:bg-[#FFF8ED]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-[#24142F]">
                          {inc.reference_code}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              inc.priority === "CRITICAL" ||
                              inc.priority === "HIGH"
                                ? "bg-[#E65C52]/15 text-[#E65C52]"
                                : "bg-[#F5A623]/20 text-[#24142F]"
                            }`}
                          >
                            {inc.priority}
                          </span>
                          <span className="rounded bg-[#24142F]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#24142F]">
                            {inc.status}
                          </span>
                        </div>
                      </div>
                      <p className="text-[#191820] line-clamp-2">
                        {inc.summary}
                      </p>
                      <div className="flex items-center justify-between text-[11px] text-[#756B78]">
                        <span className="inline-flex items-center gap-1">
                          <ShieldAlert className="w-3 h-3 text-[#D98216]" />
                          {inc.category}
                        </span>
                        <button
                          type="button"
                          onClick={() => onSelectIncident(inc.incident_id)}
                          className="font-bold text-[#D98216] hover:underline"
                        >
                          Inspect Incident →
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
