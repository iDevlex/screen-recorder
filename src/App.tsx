import { useEffect, useState, useRef } from "react";
import {
  Folder,
  Video,
  Scan,
  Gauge,
  Mic,
  ChevronRight,
  Check,
  X,
  Download,
  Play,
  Trash2,
} from "lucide-react";

type Clip = { id: number; name: string; data?: Blob };
type Config = { resolution: number; fps: number; mic: boolean };
declare global {
  interface Window {
    AndroidRecorder?: {
      start: (r: number, f: number, m: boolean) => void;
      stop: () => void;
      status: () => string;
      clips: () => string;
      open: (id: number) => void;
    };
    recorderMessage?: (text: string) => void;
  }
}
const native = window.AndroidRecorder;
function storage(op: "add" | "delete" | "list", clip?: Clip) {
  return new Promise<Clip[]>((resolve, reject) => {
    const db = indexedDB.open("screen-clips", 1);
    db.onupgradeneeded = () =>
      db.result.createObjectStore("videos", { keyPath: "id" });
    db.onerror = () => reject(db.error);
    db.onsuccess = () => {
      const tx = db.result.transaction("videos", "readwrite"),
        store = tx.objectStore("videos");
      if (op === "add") store.put(clip!);
      if (op === "delete") store.delete(clip!.id);
      const list = store.getAll();
      tx.oncomplete = () => {
        resolve(list.result.reverse());
        db.result.close();
      };
      tx.onabort = () => reject(tx.error);
    };
  });
}
function clock(seconds: number) {
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
function Wave() {
  return (
    <svg viewBox="0 0 800 160" className="wave" aria-hidden="true">
      {[-1, 1].map((s) => (
        <g key={s} transform={`translate(400 80) scale(${s} 1)`}>
          {Array.from({ length: 40 }, (_, i) => {
            const h = [
              9, 15, 24, 18, 36, 58, 40, 22, 48, 84, 113, 77, 46, 64, 43, 25,
              39, 62, 85, 55, 34, 17, 23, 42, 30, 20, 11, 24, 36, 23, 13, 8, 14,
              18, 10, 6, 11, 7, 5, 4,
            ][i];
            return (
              <rect
                key={i}
                x={138 + i * 6.6}
                y={-h / 2}
                width="3.7"
                height={h}
                rx="2"
                fill="#9361ff"
                opacity={Math.max(0.04, 0.72 - i * 0.018)}
              />
            );
          })}
        </g>
      ))}
    </svg>
  );
}
function download(clip: Clip) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(clip.data!);
  a.download = clip.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export default function App() {
  const [cfg, set] = useState<Config>(() =>
    JSON.parse(
      localStorage.getItem("config") ||
        '{"resolution":1080,"fps":30,"mic":false}',
    ),
  );
  const [start, setStart] = useState(0),
    [time, tick] = useState(0),
    [busy, wait] = useState(false),
    [modal, show] = useState(""),
    [message, say] = useState(""),
    [clips, list] = useState<Clip[]>([]),
    [url, play] = useState("");
  const recorder = useRef<MediaRecorder | null>(null),
    active = start > 0;
  useEffect(() => {
    localStorage.setItem("config", JSON.stringify(cfg));
  }, [cfg]);
  useEffect(() => {
    if (!active) return;
    const update = () =>
      tick(Math.max(0, Math.floor((Date.now() - start) / 1000)));
    update();
    const t = setInterval(update, 250);
    return () => clearInterval(t);
  }, [start]);
  useEffect(() => {
    if (!native) return;
    window.recorderMessage = say;
    const sync = () => {
      const state = Number(native.status());
      setStart(Math.max(0, state));
      wait(state < 0);
    };
    sync();
    const t = setInterval(sync, 400);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => say(""), 4200);
    return () => clearTimeout(t);
  }, [message]);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  function close() {
    play("");
    show("");
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  async function library() {
    try {
      list(native ? JSON.parse(native.clips()) : await storage("list"));
      show("Мои записи");
    } catch {
      say("Не удалось открыть записи");
    }
  }
  async function record() {
    if (busy) return;
    if (active) {
      if (native) native.stop();
      else recorder.current?.stop();
      wait(true);
      return;
    }
    if (native) {
      wait(true);
      native.start(cfg.resolution, cfg.fps, cfg.mic);
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia || !window.MediaRecorder) {
      show("Запись недоступна");
      return;
    }
    wait(true);
    let screen: MediaStream | undefined;
    const cleanup = () => {
      screen?.getTracks().forEach((t) => t.stop());
      wait(false);
      setStart(0);
    };
    try {
      const stream = (screen = await navigator.mediaDevices.getDisplayMedia({
        video: {
          height: { ideal: cfg.resolution },
          frameRate: { max: cfg.fps },
        },
        audio: false,
      }));
      if (cfg.mic) {
        const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.addTrack(mic.getAudioTracks()[0]);
      }
      const rec = (recorder.current = new MediaRecorder(stream, {
        videoBitsPerSecond: cfg.resolution * cfg.fps * 160,
      }));
      const parts: Blob[] = [];
      rec.ondataavailable = (e) => {
        if (e.data.size) parts.push(e.data);
      };
      stream.getVideoTracks()[0].onended = () => {
        if (rec.state === "recording") rec.stop();
      };
      rec.onstop = async () => {
        cleanup();
        if (!parts.length) {
          say("Нет данных для сохранения");
          return;
        }
        const id = Date.now(),
          clip = {
            id,
            name: `Запись ${new Date(id).toLocaleString("ru")}.${rec.mimeType.includes("mp4") ? "mp4" : "webm"}`,
            data: new Blob(parts, { type: rec.mimeType }),
          };
        try {
          await storage("add", clip);
          say("Видео сохранено в «Мои записи»");
        } catch {
          download(clip);
          say("Видео передано на скачивание");
        }
      };
      rec.start(1000);
      setStart(Date.now());
      wait(false);
    } catch (e) {
      cleanup();
      if ((e as Error).name === "NotAllowedError")
        say("Запись отменена или нет разрешения на захват");
      else show("Запись недоступна");
    }
  }
  const choice = modal === "Разрешение" ? "resolution" : "fps",
    unit = choice === "resolution" ? "p" : " FPS";
  return (
    <main className="flex flex-col items-center justify-center min-h-dvh">
      <header className="flex items-center w-full">
        <span className="logo">
          <Video size={25} strokeWidth={2.3} />
        </span>
        <h1>Запись экрана</h1>
        <button
          className="folder ml-auto"
          aria-label="Мои записи"
          onClick={library}
        >
          <Folder size={23} />
        </button>
      </header>
      <section className={"stage " + (active ? "active" : "")}>
        <Wave />
        <div className="dial">
          <div className="ticks" />
          <button
            aria-label={active ? "Остановить запись" : "Начать запись"}
            title={active ? "Остановить запись" : "Начать запись"}
            disabled={busy}
            onClick={record}
            className="record"
          >
            <span />
          </button>
        </div>
      </section>
      <div className="timer">{clock(active ? time : 0)}</div>
      <div className="status" role="status">
        <i style={{ background: active ? "#ff556c" : busy ? "#9971ff" : "" }} />
        {busy ? "Подождите…" : active ? "Идёт запись" : "Готово к записи"}
      </div>
      <fieldset className="settings w-full" disabled={active || busy}>
        {(
          [
            ["Разрешение", Scan, cfg.resolution + "p"],
            ["Частота кадров", Gauge, cfg.fps + " FPS"],
            ["Микрофон", Mic, ""],
          ] as const
        ).map(([name, Icon, value]) => (
          <button
            key={name}
            className="row"
            role={value ? undefined : "switch"}
            aria-checked={value ? undefined : cfg.mic}
            onClick={() =>
              value ? show(name) : set({ ...cfg, mic: !cfg.mic })
            }
          >
            <span className="icon">
              <Icon size={21} />
            </span>
            {name}
            {value ? (
              <span className="value ml-auto flex items-center">
                {value}
                <ChevronRight size={18} />
              </span>
            ) : (
              <span className={"switch ml-auto " + (cfg.mic ? "on" : "")} />
            )}
          </button>
        ))}
      </fieldset>
      {modal && (
        <div className="overlay" onClick={close}>
          <section
            role="dialog"
            aria-label={modal}
            className="panel"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="flex items-center justify-between">
              {modal}
              <button aria-label="Закрыть" onClick={close}>
                <X />
              </button>
            </h2>
            {modal === "Запись недоступна" ? (
              <p>
                Этот браузер не поддерживает захват экрана или блокирует его. На
                телефоне используйте Android-версию приложения.
              </p>
            ) : modal === "Мои записи" ? (
              <>
                {url && <video src={url} controls autoPlay />}
                {!clips.length && (
                  <p>Здесь появятся сохранённые записи экрана.</p>
                )}
                {clips.map((c) => (
                  <div className="clip flex items-center gap-3" key={c.id}>
                    <button
                      className="flex items-center gap-2 text-left flex-1"
                      onClick={() =>
                        native
                          ? native.open(c.id)
                          : play(URL.createObjectURL(c.data!))
                      }
                    >
                      <Play size={18} />
                      {c.name}
                    </button>
                    {!native && (
                      <>
                        <button
                          aria-label="Скачать"
                          onClick={() => download(c)}
                        >
                          <Download size={19} />
                        </button>
                        <button
                          aria-label="Удалить"
                          onClick={async () => {
                            if (confirm("Удалить запись?")) {
                              play("");
                              list(await storage("delete", c));
                            }
                          }}
                        >
                          <Trash2 size={19} />
                        </button>
                      </>
                    )}
                  </div>
                ))}
              </>
            ) : (
              (choice === "resolution" ? [1080, 720, 480] : [60, 30, 24]).map(
                (n) => (
                  <button
                    className="row"
                    key={n}
                    onClick={() => {
                      set({ ...cfg, [choice]: n });
                      close();
                    }}
                  >
                    {n}
                    {unit}
                    {n === cfg[choice] && (
                      <Check className="ml-auto text-violet-600" />
                    )}
                  </button>
                ),
              )
            )}
          </section>
        </div>
      )}
      {message && (
        <div className="toast" role="status">
          {message}
        </div>
      )}
    </main>
  );
}
