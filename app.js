/**
 * Tashkeel scanner — OCR (Tesseract) + diacritization (Gemini API).
 */
import Tesseract from "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.esm.min.js";

const STORAGE_KEY = "tashkeel_gemini_api_key";
const STORAGE_MODEL = "tashkeel_gemini_model";

/** Arabic combining marks (harakat) + tatweel */
const HARAKAT_RE =
  /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u08D4-\u08E1\u08E3-\u08FF\uFE70-\uFE7F]/g;

function stripHarakat(s) {
  return s.replace(HARAKAT_RE, "").replace(/\u0640/g, ""); // tatweel
}

function setStatus(el, message, variant = "") {
  el.textContent = message;
  el.className = "status-line" + (variant ? ` ${variant}` : "");
}

function getStoredKey() {
  return localStorage.getItem(STORAGE_KEY) || "";
}

function getStoredModel() {
  return localStorage.getItem(STORAGE_MODEL) || "gemini-2.0-flash";
}

async function runOcr(imageSource) {
  const { data } = await Tesseract.recognize(imageSource, "ara", {
    logger: () => {},
  });
  return (data.text || "").trim();
}

async function geminiAddTashkeel(plainArabic, apiKey, modelId) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const prompt = `Anda pakar tajwid dan ortografi Arab. Tambahkan harakat (tashkeel) yang lengkap dan wajar pada teks Arab berikut agar dapat dibaca dengan jelas: fatḥah, kasrah, ḍammah, sukūn, syaddah, dan tanwin bila perlu. Keluaran HANYA teks Arab yang sudah berharakat, tanpa terjemahan, tanpa penjelasan, tanpa markdown, tanpa tanda kutip.\n\nTeks:\n${plainArabic}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.15,
        maxOutputTokens: 4096,
      },
    }),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = json?.error?.message || res.statusText || "Permintaan Gemini gagal";
    throw new Error(msg);
  }
  const text =
    json?.candidates?.[0]?.content?.parts
      ?.map((p) => p.text)
      .join("")
      .trim() || "";
  if (!text) throw new Error("Model tidak mengembalikan teks.");
  return text.replace(/^["'`]+|["'`]+$/g, "").trim();
}

function wireTabs(root) {
  const tabs = [...root.querySelectorAll(".tab")];
  const panels = {
    text: document.getElementById("panel-text"),
    image: document.getElementById("panel-image"),
    camera: document.getElementById("panel-camera"),
  };

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const name = tab.dataset.tab;
      tabs.forEach((t) => {
        t.classList.toggle("active", t === tab);
        t.setAttribute("aria-selected", String(t === tab));
      });
      Object.entries(panels).forEach(([key, el]) => {
        const on = key === name;
        el.classList.toggle("active", on);
        el.hidden = !on;
      });
    });
  });
}

const PLACEHOLDER_CLASS = "is-placeholder";

function refreshCopyButtons(els) {
  const r = els.ocrOut.textContent.trim();
  const hasRaw = Boolean(r && r !== "—");
  els.btnCopyRaw.disabled = !hasRaw;
  const tashPlaceholder = els.tashkeelOut.classList.contains(PLACEHOLDER_CLASS);
  const t = els.tashkeelOut.textContent.trim();
  els.btnCopy.disabled = !t || t === "—" || tashPlaceholder;
}

async function processPipeline(rawText, els, options = {}) {
  const { skipOcr } = options;
  const apiKey = getStoredKey();
  const modelId = getStoredModel();

  const cleaned = stripHarakat(rawText).trim();
  if (!cleaned) {
    setStatus(els.status, "Tidak ada teks Arab yang terdeteksi.", "error");
    refreshCopyButtons(els);
    return;
  }

  els.ocrOut.textContent = cleaned;
  els.tashkeelOut.textContent = "—";
  els.tashkeelOut.classList.remove(PLACEHOLDER_CLASS);
  els.btnCopy.disabled = true;
  els.btnCopyRaw.disabled = true;

  if (!apiKey) {
    setStatus(
      els.status,
      skipOcr
        ? "Teks siap. Tambahkan kunci Gemini (menu API) untuk tashkeel."
        : "OCR selesai. Tambahkan kunci Gemini (menu API) untuk tashkeel.",
      "ok"
    );
    els.footnote.textContent =
      "Tanpa kunci API, hasil berharakat tidak dihasilkan. Teks sumber (tanpa harakat) ditampilkan di panel kiri.";
    els.tashkeelOut.textContent =
      "〔Atur kunci Gemini di menu « API » untuk menampilkan teks lengkap berharakat di sini.〕";
    els.tashkeelOut.classList.add(PLACEHOLDER_CLASS);
    els.tashkeelOut.setAttribute("dir", "ltr");
    refreshCopyButtons(els);
    return;
  }

  els.tashkeelOut.setAttribute("dir", "rtl");
  setStatus(els.status, skipOcr ? "Menambah harakat…" : "Memproses dengan Gemini…", "loading");
  try {
    const out = await geminiAddTashkeel(cleaned, apiKey, modelId);
    els.tashkeelOut.textContent = out;
    els.tashkeelOut.classList.remove(PLACEHOLDER_CLASS);
    setStatus(els.status, "Selesai.", "ok");
    els.footnote.textContent = "";
  } catch (e) {
    setStatus(els.status, e.message || String(e), "error");
    els.tashkeelOut.classList.add(PLACEHOLDER_CLASS);
    els.tashkeelOut.textContent =
      "〔Gagal memanggil Gemini. Periksa kunci, kuota, dan pembatasan referrer di AI Studio.〕";
    els.tashkeelOut.setAttribute("dir", "ltr");
    els.footnote.textContent =
      "Periksa kuota API, nama model, dan pembatasan kunci (HTTP referrer) di Google AI Studio.";
  }
  refreshCopyButtons(els);
}

function main() {
  const els = {
    status: document.getElementById("status-line"),
    ocrOut: document.getElementById("ocr-out"),
    tashkeelOut: document.getElementById("tashkeel-out"),
    footnote: document.getElementById("api-footnote"),
    btnCopy: document.getElementById("btn-copy"),
    btnCopyRaw: document.getElementById("btn-copy-raw"),
    rawText: document.getElementById("raw-text"),
    btnProcessText: document.getElementById("btn-process-text"),
    btnClearText: document.getElementById("btn-clear-text"),
    fileInput: document.getElementById("file-input"),
    dropzone: document.getElementById("dropzone"),
    previewWrap: document.getElementById("preview-wrap"),
    previewImg: document.getElementById("preview-img"),
    previewTxt: document.getElementById("preview-txt"),
    btnScanImage: document.getElementById("btn-scan-image"),
    video: document.getElementById("video"),
    captureCanvas: document.getElementById("capture-canvas"),
    btnStartCamera: document.getElementById("btn-start-camera"),
    btnCapture: document.getElementById("btn-capture"),
    btnStopCamera: document.getElementById("btn-stop-camera"),
    modal: document.getElementById("modal-settings"),
    btnSettings: document.getElementById("btn-settings"),
    apiKey: document.getElementById("api-key"),
    modelId: document.getElementById("model-id"),
    btnSaveKey: document.getElementById("btn-save-key"),
    btnCloseModal: document.getElementById("btn-close-modal"),
  };

  wireTabs(document.body);

  let fileObjectUrl = null;
  let currentImageBlob = null;
  let currentTxt = null;
  let mediaStream = null;

  function revokeFileUrl() {
    if (fileObjectUrl) {
      URL.revokeObjectURL(fileObjectUrl);
      fileObjectUrl = null;
    }
  }

  els.btnSettings.addEventListener("click", () => {
    els.apiKey.value = getStoredKey();
    els.modelId.value = getStoredModel();
    els.modal.showModal();
  });

  els.btnSaveKey.addEventListener("click", () => {
    const k = els.apiKey.value.trim();
    const m = els.modelId.value.trim();
    if (k) localStorage.setItem(STORAGE_KEY, k);
    else localStorage.removeItem(STORAGE_KEY);
    if (m) localStorage.setItem(STORAGE_MODEL, m);
    setStatus(els.status, "Pengaturan disimpan.", "ok");
  });

  els.btnCloseModal.addEventListener("click", () => els.modal.close());

  els.btnClearText.addEventListener("click", () => {
    els.rawText.value = "";
    els.ocrOut.textContent = "—";
    els.tashkeelOut.textContent = "—";
    els.tashkeelOut.classList.remove(PLACEHOLDER_CLASS);
    els.tashkeelOut.setAttribute("dir", "rtl");
    refreshCopyButtons(els);
    setStatus(els.status, "");
  });

  els.btnProcessText.addEventListener("click", async () => {
    const t = els.rawText.value;
    await processPipeline(t, els, { skipOcr: true });
  });

  els.btnCopy.addEventListener("click", async () => {
    const t = els.tashkeelOut.textContent;
    if (!t || t === "—" || els.tashkeelOut.classList.contains(PLACEHOLDER_CLASS)) return;
    try {
      await navigator.clipboard.writeText(t);
      setStatus(els.status, "Teks berharakat disalin.", "ok");
    } catch {
      setStatus(els.status, "Salin manual: pilih teks hasil.", "error");
    }
  });

  els.btnCopyRaw.addEventListener("click", async () => {
    const t = els.ocrOut.textContent;
    if (!t || t === "—") return;
    try {
      await navigator.clipboard.writeText(t);
      setStatus(els.status, "Teks sumber disalin.", "ok");
    } catch {
      setStatus(els.status, "Salin manual: pilih teks sumber.", "error");
    }
  });

  function resetPreview() {
    revokeFileUrl();
    currentImageBlob = null;
    currentTxt = null;
    els.previewWrap.classList.add("hidden");
    els.previewImg.removeAttribute("src");
    els.previewTxt.classList.add("hidden");
    els.previewTxt.textContent = "";
    els.btnScanImage.disabled = true;
  }

  async function handleFile(file) {
    if (!file) return;
    resetPreview();
    if (file.type.startsWith("image/")) {
      fileObjectUrl = URL.createObjectURL(file);
      currentImageBlob = file;
      els.previewImg.src = fileObjectUrl;
      els.previewImg.classList.remove("hidden");
      els.previewTxt.classList.add("hidden");
      els.previewWrap.classList.remove("hidden");
      els.btnScanImage.disabled = false;
      setStatus(els.status, "Gambar siap dipindai.", "ok");
    } else if (file.type === "text/plain" || file.name.endsWith(".txt")) {
      const text = await file.text();
      currentTxt = text;
      els.previewTxt.textContent = text.slice(0, 2000) + (text.length > 2000 ? "\n…" : "");
      els.previewTxt.classList.remove("hidden");
      els.previewImg.classList.add("hidden");
      els.previewWrap.classList.remove("hidden");
      els.btnScanImage.disabled = false;
      setStatus(els.status, "File teks dimuat.", "ok");
    } else {
      setStatus(els.status, "Format tidak didukung.", "error");
    }
  }

  els.fileInput.addEventListener("change", (e) => handleFile(e.target.files?.[0]));

  ["dragenter", "dragover"].forEach((ev) => {
    els.dropzone.addEventListener(ev, (e) => {
      e.preventDefault();
      els.dropzone.classList.add("dragover");
    });
  });
  ["dragleave", "drop"].forEach((ev) => {
    els.dropzone.addEventListener(ev, (e) => {
      e.preventDefault();
      els.dropzone.classList.remove("dragover");
    });
  });
  els.dropzone.addEventListener("drop", (e) => {
    const f = e.dataTransfer?.files?.[0];
    handleFile(f);
  });
  els.dropzone.addEventListener("click", () => els.fileInput.click());

  els.btnScanImage.addEventListener("click", async () => {
    try {
      if (currentTxt != null) {
        await processPipeline(currentTxt, els, { skipOcr: true });
        return;
      }
      if (!currentImageBlob) return;
      setStatus(els.status, "OCR sedang berjalan (pertama kali unduh data bahasa)…", "loading");
      els.btnScanImage.disabled = true;
      const text = await runOcr(currentImageBlob);
      await processPipeline(text, els, { skipOcr: false });
    } catch (e) {
      setStatus(els.status, e.message || String(e), "error");
    } finally {
      els.btnScanImage.disabled = !(currentImageBlob || currentTxt);
    }
  });

  async function startCamera() {
    stopCamera();
    setStatus(els.status, "Meminta izin kamera…", "loading");
    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1280 } },
        audio: false,
      });
      els.video.srcObject = mediaStream;
      await els.video.play();
      els.btnCapture.disabled = false;
      els.btnStopCamera.disabled = false;
      setStatus(els.status, "Kamera aktif.", "ok");
    } catch (e) {
      setStatus(els.status, e.message || "Kamera ditolak atau tidak tersedia.", "error");
    }
  }

  function stopCamera() {
    if (mediaStream) {
      mediaStream.getTracks().forEach((t) => t.stop());
      mediaStream = null;
    }
    els.video.srcObject = null;
    els.btnCapture.disabled = true;
    els.btnStopCamera.disabled = true;
  }

  els.btnStartCamera.addEventListener("click", startCamera);
  els.btnStopCamera.addEventListener("click", () => {
    stopCamera();
    setStatus(els.status, "Kamera dimatikan.", "");
  });

  els.btnCapture.addEventListener("click", async () => {
    const v = els.video;
    if (!v.videoWidth) return;
    const c = els.captureCanvas;
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    const ctx = c.getContext("2d");
    ctx.drawImage(v, 0, 0);
    setStatus(els.status, "Memproses foto…", "loading");
    els.btnCapture.disabled = true;
    try {
      const blob = await new Promise((resolve) => c.toBlob(resolve, "image/jpeg", 0.92));
      if (!blob) throw new Error("Gagal mengambil gambar.");
      const text = await runOcr(blob);
      els.rawText.value = text;
      await processPipeline(text, els, { skipOcr: false });
    } catch (e) {
      setStatus(els.status, e.message || String(e), "error");
    } finally {
      els.btnCapture.disabled = !mediaStream;
    }
  });

  if (!getStoredKey()) {
    els.footnote.textContent =
      "Tip: buka Pengaturan API dan masukkan kunci Gemini (gratis di AI Studio) untuk tashkeel otomatis.";
  }
}

main();
