"use client";
// خانة اختيار من قائمة طويلة (صنف، موقع، حساب، زبون): تكتب جزءاً من الاسم، أو تقوله، أو تمسح الباركود، وتختار من المطابقات.
// تُرسَل القيمة في النموذج كأي قائمة منسدلة (خانة مخفية بالاسم نفسه)، والقوائم القصيرة تبقى قائمة المتصفح المعتادة.
import { typedHint } from "@/lib/voice/hint";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { plainCode } from "@/core/barcode/scan";
import { SearchIndex } from "@/lib/search/engine";
import { playCue } from "@/lib/sound";
import { useVoice } from "@/lib/voice/useVoice";
import { MicToggle, VoiceFailureNote } from "@/components/voice/SearchBox";
import { Icon } from "@/components/shell/icons";
import { inputClass } from "./styles";

export interface PickOption {
  value: string;
  label: string;
  /** سطر صغير تحت الاسم: الرمز أو السعر أو المكان. */
  hint?: string;
  /** رمز وباركود: مطابقتهما كاملةً تختار مباشرة. */
  codes?: readonly (string | null | undefined)[];
  /** كلمات يُبحث بها ولا تُعرض. */
  words?: string;
}

const SHOWN = 40;
/** فهرس لكل قائمة، يُبنى عند أول فتح ويُشارك بين كل الخانات التي تعرضها. */
const indexes = new WeakMap<readonly PickOption[], SearchIndex<PickOption>>();
export function pickIndex<T extends PickOption>(options: readonly T[]): SearchIndex<T> {
  let index = indexes.get(options);
  if (!index) {
    index = new SearchIndex(options, (o) => ({ name: o.label, codes: o.codes, extra: [o.hint ?? "", o.words ?? ""] }));
    indexes.set(options, index);
  }
  return index as unknown as SearchIndex<T>;
}

export interface PickerProps {
  options: readonly PickOption[];
  name?: string;
  /** متحكَّم بها من الخارج؛ وإلا فالقيمة هنا وتبدأ من defaultValue. */
  value?: string;
  defaultValue?: string;
  onChange?: (value: string, option: PickOption | null) => void;
  required?: boolean;
  /** اسم الخانة لقارئ الشاشة حين لا يكون لها عنوان ظاهر. */
  label?: string;
  placeholder?: string;
  /** نص الخيار الفارغ: «زبون نقدي»، «بلا تخصيص». */
  empty?: string;
  /** حتى هذا العدد من الخيارات تُعرض قائمة المتصفح. */
  native?: number;
  id?: string;
  className?: string;
  "aria-describedby"?: string;
}

export function Picker({ native = 8, ...props }: PickerProps) {
  return props.options.length <= native ? <NativePick {...props} /> : <Combo {...props} />;
}

function NativePick({ options, name, value, defaultValue = "", onChange, required, label, placeholder, empty, id, className = "", "aria-describedby": describedBy }: Omit<PickerProps, "native">) {
  const [own, setOwn] = useState(defaultValue);
  const current = value ?? own;
  return (
    <select
      id={id}
      name={name}
      required={required}
      aria-label={label}
      aria-describedby={describedBy}
      value={current}
      onChange={(e) => {
        setOwn(e.target.value);
        onChange?.(e.target.value, options.find((o) => o.value === e.target.value) ?? null);
      }}
      className={`${inputClass} ${className}`}
    >
      {!required || !defaultValue ? <option value="">{empty ?? typedHint(placeholder) ?? (required ? "اختر" : "—")}</option> : null}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.hint ? `${o.label} · ${o.hint}` : o.label}
        </option>
      ))}
    </select>
  );
}

function Combo({ options, name, value, defaultValue = "", onChange, required = false, label, placeholder, empty, id, className = "", "aria-describedby": describedBy }: Omit<PickerProps, "native">) {
  const listId = useId();
  const root = useRef<HTMLSpanElement>(null);
  const shell = useRef<HTMLSpanElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const hidden = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [own, setOwn] = useState(defaultValue);
  const current = value ?? own;
  /** ما يُكتب الآن. null: تعرض الخانة اسم المختار. */
  const [text, setText] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const selected = useMemo(() => options.find((o) => o.value === current) ?? null, [options, current]);
  const matches = useMemo(() => {
    if (!open) return [];
    const q = (text ?? "").trim();
    return q ? pickIndex(options).search(q, SHOWN).map((h) => h.item) : options.slice(0, SHOWN);
  }, [open, options, text]);
  const at = Math.min(active, Math.max(matches.length - 1, 0));

  const choose = useCallback(
    (o: PickOption | null) => {
      setText(null);
      setOpen(false);
      setActive(0);
      setOwn(o?.value ?? "");
      onChange?.(o?.value ?? "", o);
    },
    [onChange],
  );

  /** ترك الخانة: ما طابق صنفاً واحداً بوضوح يُختار، والباقي يبقى ظاهراً ويُنبَّه إليه بدل أن يضيع. */
  const leave = useCallback(() => {
    setOpen(false);
    if (text === null) return;
    const q = text.trim();
    if (!q) return choose(null);
    const [a, b] = pickIndex(options).search(q, 2);
    if (a && (a.exact || (a.score >= 0.93 && (!b || a.score - b.score >= 0.08)))) choose(a.item);
  }, [choose, options, text]);

  const voice = useVoice({
    onInterim: (t) => {
      setText(t);
      setOpen(true);
      setActive(0);
    },
    onHeard: ({ alternatives }) => {
      const { text: best, hits } = pickIndex(options).best(alternatives);
      const [a, b] = hits;
      if (a && (a.exact || (a.score >= 0.75 && (!b || a.score - b.score >= 0.12)))) {
        playCue("scan");
        choose(a.item);
        return;
      }
      playCue(hits.length ? "scan" : "error");
      setText(best);
      setActive(0);
      setOpen(true);
    },
  });
  const listening = voice.state !== "idle";

  // ما كُتب ولم يُختر لا يُرسل بصمت: المتصفح يوقف الإرسال عند هذه الخانة ويقول السبب
  const unresolved = text !== null && text.trim() !== "" && !open;
  useEffect(() => {
    input.current?.setCustomValidity(unresolved ? "اختر من القائمة: اكتب جزءاً من الاسم ثم اضغط النتيجة" : "");
  }, [unresolved]);

  // تعبئة من خارج الخانة (الإدخال الصوتي للسندات) أو تفريغ النموذج
  useEffect(() => {
    const el = hidden.current;
    if (!el) return;
    const find = (v: string) => options.find((o) => o.value === v) ?? null;
    const onSet = () => choose(find(el.value));
    const onReset = () => choose(find(defaultValue));
    const form = el.form;
    el.addEventListener("change", onSet);
    form?.addEventListener("reset", onReset);
    return () => {
      el.removeEventListener("change", onSet);
      form?.removeEventListener("reset", onReset);
    };
  }, [choose, defaultValue, options]);

  // القائمة في الطبقة العليا (popover) فلا تقصها بطاقة ولا نافذة، وموضعها من الخانة: تحتها، أو فوقها حين تضيق الشاشة بلوحة المفاتيح
  useLayoutEffect(() => {
    if (!open) return;
    const el = list.current;
    if (!el) return;
    try {
      el.showPopover?.();
    } catch {
      // مفتوحة أصلاً
    }
    const place = () => {
      const box = shell.current?.getBoundingClientRect();
      if (!box) return;
      const view = window.visualViewport;
      const top = view?.offsetTop ?? 0;
      const height = view?.height ?? window.innerHeight;
      const below = top + height - box.bottom - 12;
      const above = box.top - top - 12;
      const up = below < 190 && above > below;
      const width = Math.min(Math.max(box.width, 260), window.innerWidth - 16);
      el.style.width = `${width}px`;
      el.style.left = `${Math.min(Math.max(8, box.right - width), window.innerWidth - width - 8)}px`;
      el.style.maxHeight = `${Math.min(330, Math.max(130, up ? above : below))}px`;
      el.style.top = up ? "auto" : `${box.bottom + 4}px`;
      el.style.bottom = up ? `${window.innerHeight - box.top + 4}px` : "auto";
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    window.visualViewport?.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("resize", place);
    };
  }, [open]);

  // بعد الصوت قد تُفتح القائمة والتركيز خارجها: ضغطة في أي مكان آخر تغلقها
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (e.target instanceof Node && !root.current?.contains(e.target)) leave();
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [leave, open]);

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return setOpen(true);
      const to = Math.max(0, Math.min(matches.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)));
      setActive(to);
      list.current?.children[to]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      // القارئ يكتب الرمز ثم Enter: تُقرأ الخانة نفسها لا الحالة التي قد تتأخر عنها
      const typed = text === null ? "" : e.currentTarget.value.trim();
      if (!open && !typed) return; // Enter على خانة مختارة يرسل النموذج كالمعتاد
      e.preventDefault();
      const hit = typed ? pickIndex(options).search(plainCode(typed), 1)[0] : null;
      const pick = hit?.exact ? hit.item : matches[at];
      if (pick && (typed || open)) {
        playCue("scan");
        choose(pick);
      } else playCue("error");
    } else if (e.key === "Escape" && (open || text !== null)) {
      e.preventDefault();
      e.stopPropagation();
      voice.cancel();
      setText(null);
      setOpen(false);
    }
  }

  const shown = text ?? selected?.label ?? "";
  return (
    <span
      ref={root}
      className={`relative block min-w-0 ${className}`}
      onBlur={(e) => {
        if (!root.current?.contains(e.relatedTarget as Node | null)) leave();
      }}
    >
      {name ? <input ref={hidden} type="hidden" name={name} value={current} /> : <input ref={hidden} type="hidden" value={current} />}
      <span
        ref={shell}
        className={`flex items-center rounded-xl border bg-canvas/60 transition-[border-color,box-shadow] duration-150 focus-within:border-brand-500 focus-within:shadow-[0_0_0_3px_rgb(var(--brand-ring-rgb)/0.25)] ${
          listening ? "border-gold" : unresolved ? "border-rose-500" : "border-ink-300/80"
        }`}
      >
        <input
          ref={input}
          id={id}
          type="text"
          size={1} // عرضها عرض مكانها، لا عرض المتصفح الافتراضي الذي يدفعها خارج شاشة الهاتف
          role="combobox"
          aria-label={label}
          aria-describedby={describedBy}
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && matches.length ? `${listId}-${at}` : undefined}
          aria-invalid={unresolved || undefined}
          required={required}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          value={shown}
          placeholder={typedHint(listening ? "تكلّم الآن…" : (placeholder ?? empty ?? "اكتب أو قل الاسم"))}
          onFocus={(e) => {
            e.currentTarget.select();
            setOpen(true);
          }}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            setText(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={onKeyDown}
          className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm text-ink-900 outline-none placeholder:text-ink-400 focus-visible:outline-none"
        />
        {(shown && !listening && (!required || text !== null)) ? (
          <button
            type="button"
            onClick={() => {
              choose(null);
              input.current?.focus();
            }}
            aria-label="إفراغ الخانة"
            className="flex size-9 shrink-0 items-center justify-center rounded-lg text-ink-400 hover:text-ink-900"
          >
            <Icon name="x" className="size-4" />
          </button>
        ) : null}
        <MicToggle voice={voice} label={label ? `${label}: بالصوت` : "اختر بالصوت"} className="me-0.5 size-9 rounded-lg" />
      </span>
      {unresolved ? <span className="mt-1 block text-xs text-rose-700">لم يُختر شيء بعد: اضغط الخانة واختر من القائمة.</span> : null}
      <VoiceFailureNote voice={voice} className="mt-1.5" />
      {open ? (
        <ul
          ref={list}
          id={listId}
          popover="manual"
          role="listbox"
          aria-label={label ?? "النتائج"}
          className="fixed inset-auto z-[70] m-0 overflow-y-auto overscroll-contain rounded-xl border-0 bg-paper p-1 text-sm text-ink-900 shadow-lift ring-1 ring-ink-900/15"
        >
          {matches.map((o, i) => (
            <li
              key={o.value}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={o.value === current}
              onMouseDown={(e) => e.preventDefault()} // يبقى التركيز في الخانة
              onMouseMove={() => i !== at && setActive(i)}
              onClick={(e) => {
                e.preventDefault(); // داخل <label>: لا تُعاد فتح القائمة
                playCue("scan");
                choose(o);
              }}
              className={`flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-1.5 ${i === at ? "bg-brand-500/15" : ""}`}
            >
              <span className="min-w-0 leading-snug [overflow-wrap:anywhere]">{o.label}</span>
              {o.hint ? (
                <bdi className="shrink-0 text-xs text-ink-500">{o.hint}</bdi>
              ) : null}
            </li>
          ))}
          {matches.length === 0 ? <li className="px-3 py-3 text-ink-600">لا شيء بهذا الاسم. جرّب كلمة أقصر.</li> : null}
          {matches.length === SHOWN && options.length > SHOWN ? <li className="px-3 py-2 text-xs text-ink-500">يظهر أول {SHOWN} من {options.length}. اكتب أو تكلّم للوصول أسرع.</li> : null}
        </ul>
      ) : null}
    </span>
  );
}
