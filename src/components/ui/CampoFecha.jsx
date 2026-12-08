import DatePicker, { registerLocale } from "react-datepicker";
import { es } from "date-fns/locale/es";

registerLocale("es", es);

/* ── Campo de fecha propio (2026-12-08) ──────────────────────────────────────
   Pedido de Ariel: «los calendarios de todos los módulos deben ser
   customizados». Reemplaza a <input type="date" | "datetime-local" | "time" |
   "month"> sin cambiar quien lo usa:
     · `value` va y vuelve en el MISMO texto que el input nativo
       (AAAA-MM-DD, AAAA-MM-DDTHH:mm, HH:mm, AAAA-MM);
     · `onChange` recibe un evento con `target.value` (y `target.name`), así
       los `onChange={(e) => …e.target.value}` de siempre siguen igual;
     · `min` / `max` en el mismo formato.
   El calendario se abre en una capa propia (no lo corta un modal con scroll). */

const dos = (n) => String(n).padStart(2, "0");
const FORMATOS = {
  date: { mostrar: "dd-MM-yyyy", ph: "dd-mm-aaaa" },
  "datetime-local": { mostrar: "dd-MM-yyyy HH:mm", ph: "dd-mm-aaaa hh:mm" },
  time: { mostrar: "HH:mm", ph: "hh:mm" },
  month: { mostrar: "MM-yyyy", ph: "mm-aaaa" },
};

function aFecha(v, tipo) {
  const s = String(v || "").trim();
  if (!s) return null;
  let d = null;
  if (tipo === "time") {
    const m = s.match(/^(\d{1,2}):(\d{2})/);
    if (m) { d = new Date(); d.setHours(Number(m[1]), Number(m[2]), 0, 0); }
  } else if (tipo === "month") {
    const m = s.match(/^(\d{4})-(\d{2})/);
    if (m) d = new Date(Number(m[1]), Number(m[2]) - 1, 1);
  } else {
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
    if (m) d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] || 0), Number(m[5] || 0));
  }
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

function aTexto(d, tipo) {
  if (!d) return "";
  const f = `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
  const h = `${dos(d.getHours())}:${dos(d.getMinutes())}`;
  if (tipo === "time") return h;
  if (tipo === "month") return f.slice(0, 7);
  if (tipo === "datetime-local") return `${f}T${h}`;
  return f;
}

export default function CampoFecha({
  type = "date",
  value,
  onChange,
  onBlur,
  min,
  max,
  name,
  id,
  disabled,
  readOnly,
  required,
  placeholder,
  className = "input",
  style,
  title,
  autoFocus,
  isClearable = true,
}) {
  const tipo = FORMATOS[type] ? type : "date";
  const f = FORMATOS[tipo];
  const emitir = (texto) => onChange?.({ target: { value: texto, name }, currentTarget: { value: texto, name } });
  return (
    <span className="campo-fecha" style={style?.width || style?.flex ? { width: style.width, flex: style.flex, minWidth: style.minWidth } : undefined}>
      <DatePicker
        selected={aFecha(value, tipo)}
        onChange={(d) => emitir(aTexto(d, tipo))}
        onBlur={onBlur}
        dateFormat={f.mostrar}
        timeFormat="HH:mm"
        timeIntervals={tipo === "time" ? 15 : 30}
        timeCaption="Hora"
        showTimeSelect={tipo === "datetime-local" || tipo === "time"}
        showTimeSelectOnly={tipo === "time"}
        showMonthYearPicker={tipo === "month"}
        locale="es"
        placeholderText={placeholder || f.ph}
        isClearable={isClearable && !disabled && !readOnly && !required}
        disabled={disabled}
        readOnly={readOnly}
        required={required}
        minDate={tipo === "time" ? undefined : aFecha(min, tipo) || undefined}
        maxDate={tipo === "time" ? undefined : aFecha(max, tipo) || undefined}
        name={name}
        id={id}
        title={title}
        autoFocus={autoFocus}
        className={className}
        wrapperClassName="trazabilidad-datepicker campo-fecha-wrap"
        portalId="campo-fecha-capa"
        autoComplete="off"
      />
    </span>
  );
}
