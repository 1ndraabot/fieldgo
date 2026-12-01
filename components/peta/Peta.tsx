'use client';

import { Map as PetaMapLibre, Marker, NavigationControl, Popup, type StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef } from 'react';

/** Gaya raster OpenStreetMap tanpa layanan gaya eksternal (tidak butuh API key). */
const GAYA: StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      maxzoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
    },
  },
  layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
};

const TAMPILAN = 'h-[280px] w-full';

/** Pin SVG biasa (tanpa aset PNG) dengan ujung bawah sebagai titik koordinat. */
function elemenPin(): HTMLDivElement {
  const el = document.createElement('div');
  el.style.width = '32px';
  el.style.height = '40px';
  el.style.cursor = 'pointer';
  el.style.filter = 'drop-shadow(0 3px 4px rgba(11, 43, 30, .35))';
  el.innerHTML =
    '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="40" viewBox="0 0 32 40" aria-hidden="true">' +
    '<path d="M16 38.5s12.5-13 12.5-22.5A12.5 12.5 0 0 0 3.5 16c0 9.5 12.5 22.5 12.5 22.5Z" fill="#0E8A4A" stroke="#FFFFFF" stroke-width="2"/>' +
    '<circle cx="16" cy="15.5" r="5" fill="#FFFFFF"/>' +
    '</svg>';
  return el;
}

type Peta = PetaMapLibre;

/** Peta statis: satu pin di titik lapangan + popup nama (detail lapangan publik, FR-PUB-03). */
export function PetaStatis({ latitude, longitude, nama }: { latitude: number; longitude: number; nama: string }) {
  const wadah = useRef<HTMLDivElement>(null);
  const peta = useRef<Peta | null>(null);
  const marker = useRef<Marker | null>(null);
  const awal = useRef<[number, number]>([longitude, latitude]);

  useEffect(() => {
    const el = wadah.current;
    if (!el) return;
    const p = new PetaMapLibre({
      container: el,
      style: GAYA,
      center: awal.current,
      zoom: 16,
      scrollZoom: false,
      dragRotate: false,
      pitchWithRotate: false,
      attributionControl: { compact: true },
    });
    p.addControl(new NavigationControl({ showCompass: false }), 'top-right');

    const pengamat = new ResizeObserver(() => p.resize());
    pengamat.observe(el);
    peta.current = p;

    return () => {
      pengamat.disconnect();
      peta.current = null;
      marker.current = null;
      p.remove();
    };
  }, []);

  useEffect(() => {
    if (!peta.current) return;
    if (!marker.current) {
      marker.current = new Marker({ element: elemenPin(), anchor: 'bottom' })
        .setLngLat([longitude, latitude])
        .setPopup(new Popup({ offset: 36 }).setText(nama))
        .addTo(peta.current);
      return;
    }
    marker.current.setLngLat([longitude, latitude]);
    marker.current.getPopup()?.setText(nama);
    peta.current.easeTo({ center: [longitude, latitude], duration: 250 });
  }, [latitude, longitude, nama]);

  return <div ref={wadah} className={TAMPILAN} />;
}

/** Peta pemilih lokasi (admin, FR-ADM-02): klik lokasi di peta untuk mengisi latitude/longitude. */
export function PetaPilih({ latitude, longitude, onChange }: {
  latitude: number | null; longitude: number | null; onChange: (lat: number, lng: number) => void;
}) {
  const wadah = useRef<HTMLDivElement>(null);
  const peta = useRef<Peta | null>(null);
  const marker = useRef<Marker | null>(null);
  const ubah = useRef(onChange);
  ubah.current = onChange;

  // Default pusat Jakarta bila belum ada koordinat; nilai awal dibekukan agar klik tidak me-render ulang peta.
  const awal = useRef<{ pusat: [number, number]; zoom: number }>({
    pusat: [longitude ?? 107.65, latitude ?? -6.9],
    zoom: latitude === null ? 10 : 16,
  });

  useEffect(() => {
    const el = wadah.current;
    if (!el) return;
    const p = new PetaMapLibre({
      container: el,
      style: GAYA,
      center: awal.current.pusat,
      zoom: awal.current.zoom,
      scrollZoom: false,
      dragRotate: false,
      pitchWithRotate: false,
      attributionControl: { compact: true },
    });
    p.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    p.getCanvas().style.cursor = 'crosshair';
    p.on('click', (e) => ubah.current(Number(e.lngLat.lat.toFixed(6)), Number(e.lngLat.lng.toFixed(6))));

    const pengamat = new ResizeObserver(() => p.resize());
    pengamat.observe(el);
    peta.current = p;

    return () => {
      pengamat.disconnect();
      peta.current = null;
      marker.current = null;
      p.remove();
    };
  }, []);

  useEffect(() => {
    if (!peta.current) return;
    if (latitude === null || longitude === null) {
      marker.current?.remove();
      marker.current = null;
      return;
    }
    if (!marker.current) {
      marker.current = new Marker({ element: elemenPin(), anchor: 'bottom' })
        .setLngLat([longitude, latitude])
        .addTo(peta.current);
      return;
    }
    marker.current.setLngLat([longitude, latitude]);
    peta.current.easeTo({ center: [longitude, latitude], duration: 250 });
  }, [latitude, longitude]);

  return <div ref={wadah} className={TAMPILAN} />;
}
