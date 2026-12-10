import { useEffect, useRef, useState } from "react";
import { cargarGoogleMaps } from "../lib/googleMaps";

/* ── Campo de dirección con autocompletado de Google Places ──────────────────
   Nació dentro de Despachos y Choferes (viajes); (2026-12-10) pasó a ser
   compartido porque las direcciones de los proveedores (punto 11 del lote)
   también lo usan: así quedan con ubicación exacta y el retiro en el
   proveedor sale bien en el mapa de la ruta.
   onPlace recibe { direccion, comuna, lat, lng } al elegir una sugerencia.
   Sin la llave de Google Maps funciona como un campo de texto normal. */
export default function AutocompleteDireccion({ value, onChange, onPlace, placeholder, silencioso = false, className = "input", style }) {
  const inputRef = useRef(null);
  const onPlaceRef = useRef(onPlace);
  const [aviso, setAviso] = useState("");

  useEffect(() => { onPlaceRef.current = onPlace; }, [onPlace]);

  useEffect(() => {
    let cancel = false;
    cargarGoogleMaps()
      .then((google) => {
        if (cancel || !inputRef.current) return;
        if (!google?.maps?.places?.Autocomplete) {
          setAviso("Autocompletado no disponible; escribe la dirección manualmente.");
          return;
        }
        const ac = new google.maps.places.Autocomplete(inputRef.current, {
          componentRestrictions: { country: "cl" },
          fields: ["formatted_address", "geometry", "address_components", "name"],
          types: ["geocode"],
        });
        ac.addListener("place_changed", () => {
          const place = ac.getPlace();
          if (!place) return;
          const comp = place.address_components || [];
          const get = (t) => comp.find((c) => c.types.includes(t))?.long_name || "";
          const comuna = get("locality") || get("administrative_area_level_3") || get("administrative_area_level_2");
          onPlaceRef.current?.({
            direccion: place.formatted_address || place.name || "",
            comuna,
            lat: place.geometry?.location?.lat?.() ?? null,
            lng: place.geometry?.location?.lng?.() ?? null,
          });
        });
      })
      .catch(() => setAviso("Autocompletado no disponible (falta API key de Google Maps); escribe la dirección manualmente."));
    return () => { cancel = true; };
  }, []);

  return (
    <>
      <input
        ref={inputRef}
        className={className}
        style={style}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder || "Busca la dirección…"}
        autoComplete="off"
      />
      {aviso && !silencioso && <div style={{ fontSize: 11, color: "#b45309", marginTop: 4 }}>{aviso}</div>}
    </>
  );
}
