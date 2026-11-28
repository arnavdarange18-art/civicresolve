import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

export interface Spot { id: string; lat: number; lng: number; radius_m: number; colour: string; tip: string }

/** Leaflet map with one circle per spot. Tiles come from OpenStreetMap, which needs internet. */
export function HotspotMap({ spots, selected, onSelect, label }: { spots: Spot[]; selected: string | null; onSelect: (id: string) => void; label: string }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!spots.length || !el.current) return;
    if (!map.current) {
      map.current = L.map(el.current, { scrollWheelZoom: false });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap contributors" }).addTo(map.current);
      layer.current = L.layerGroup().addTo(map.current);
    }
    layer.current!.clearLayers();
    spots.forEach((c) => L.circle([c.lat, c.lng], { radius: Math.max(c.radius_m, 40), color: c.colour, fillOpacity: 0.25, weight: 2 }).bindTooltip(c.tip).on("click", () => onSelect(c.id)).addTo(layer.current!));
    map.current.fitBounds(L.latLngBounds(spots.map((c) => [c.lat, c.lng] as L.LatLngExpression)).pad(0.3), { maxZoom: 16 });
  }, [spots, onSelect]);

  useEffect(() => {
    const c = spots.find((r) => r.id === selected);
    if (c && map.current) map.current.flyTo([c.lat, c.lng], 16);
  }, [selected, spots]);
  useEffect(() => () => { map.current?.remove(); map.current = null; }, []);

  return <div ref={el} role="region" aria-label={label} style={{ flex: "2 1 360px", height: 440, borderRadius: 14, overflow: "hidden", minWidth: 0 }} />;
}
