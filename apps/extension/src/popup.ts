import { extractActivePageClip, ExtractedClipPayload } from './clipper/extract-page';

const CONFIG_KEY = 'postmillClipperConfig';
const HISTORY_KEY = 'postmillClipperHistory';

interface ClipperConfig {
  backendUrl: string;
  apiKey: string;
  lang?: 'vi' | 'en';
}

interface RemoteSource {
  id: string;
  name: string;
  sourceUrl?: string | null;
  platform: string;
}

interface LocalHistoryEntry {
  title: string;
  url: string;
  status: string;
  score?: number | null;
  at: string;
}

const I18N = {
  vi: {
    heading: 'Losa247 Studio — Thu thập bài đối thủ',
    connected: 'Đã kết nối',
    disconnected: 'Chưa kết nối',
    lblBackend: 'URL Backend Losa247',
    lblApiKey: 'Clipper Key (khuyên dùng khóa giới hạn pm_clip_...)',
    saveBtn: 'Lưu & Kiểm tra',
    clearBtn: 'Ngắt kết nối',
    lblSource: 'Nguồn đối thủ đã đăng ký',
    addSourceBtn: '+ Thêm nguồn',
    lblAuthor: 'Trang / Tác giả',
    lblTitle: 'Tiêu đề / Câu mở đầu',
    lblContent: 'Nội dung trích xuất (có thể chỉnh sửa trước khi gửi)',
    lblAutoAnalyze: 'Chạy AI phân tích & chấm điểm ngay sau khi lưu',
    extractBtn: 'Trích xuất lại',
    sendBtn: 'Lưu vào Losa247',
    lblHistory: 'Lịch sử thu thập gần đây',
    lblPrivacy:
      'Chỉ chạy khi bạn bấm nút (activeTab). Không theo dõi lịch sử duyệt web, không đọc mật khẩu hay cookie Facebook.',
    langSwitch: 'EN',
  },
  en: {
    heading: 'Losa247 Studio — Competitor Clipper',
    connected: 'Connected',
    disconnected: 'Disconnected',
    lblBackend: 'Losa247 Backend URL',
    lblApiKey: 'Clipper Key (prefer scoped pm_clip_... key)',
    saveBtn: 'Save & Verify',
    clearBtn: 'Disconnect',
    lblSource: 'Registered Competitor Source',
    addSourceBtn: '+ Add Source',
    lblAuthor: 'Page / Author',
    lblTitle: 'Title / Opening Hook',
    lblContent: 'Extracted Content (review & edit before sending)',
    lblAutoAnalyze: 'Run AI analysis & scoring right after import',
    extractBtn: 'Re-Extract',
    sendBtn: 'Save to Losa247',
    lblHistory: 'Recent Collection History',
    lblPrivacy:
      'User-triggered only (activeTab). Never collects browsing history, passwords, or Facebook session cookies.',
    langSwitch: 'VI',
  },
} as const;

function $(id: string): HTMLElement | null {
  return document.getElementById(id);
}

let lang: 'vi' | 'en' = 'vi';
let currentClip: ExtractedClipPayload | null = null;
let loadedSources: RemoteSource[] = [];

function applyLanguage() {
  const dict = I18N[lang];
  if ($('titleHeading')) $('titleHeading')!.textContent = dict.heading;
  if ($('lblBackend')) $('lblBackend')!.textContent = dict.lblBackend;
  if ($('lblApiKey')) $('lblApiKey')!.textContent = dict.lblApiKey;
  if ($('saveConfigBtn')) $('saveConfigBtn')!.textContent = dict.saveBtn;
  if ($('clearConfigBtn')) $('clearConfigBtn')!.textContent = dict.clearBtn;
  if ($('lblSource')) $('lblSource')!.textContent = dict.lblSource;
  if ($('addSourceBtn')) $('addSourceBtn')!.textContent = dict.addSourceBtn;
  if ($('lblAuthor')) $('lblAuthor')!.textContent = dict.lblAuthor;
  if ($('lblTitle')) $('lblTitle')!.textContent = dict.lblTitle;
  if ($('lblContent')) $('lblContent')!.textContent = dict.lblContent;
  if ($('lblAutoAnalyze')) $('lblAutoAnalyze')!.textContent = dict.lblAutoAnalyze;
  if ($('extractBtn')) $('extractBtn')!.textContent = dict.extractBtn;
  if ($('sendBtn')) $('sendBtn')!.textContent = dict.sendBtn;
  if ($('lblHistory')) $('lblHistory')!.textContent = dict.lblHistory;
  if ($('lblPrivacy')) $('lblPrivacy')!.textContent = dict.lblPrivacy;
  if ($('langToggle')) $('langToggle')!.textContent = dict.langSwitch;
}

function setConnectionBadge(connected: boolean) {
  const badge = $('connBadge');
  if (!badge) return;
  badge.textContent = connected ? I18N[lang].connected : I18N[lang].disconnected;
  badge.className = `badge ${connected ? 'ok' : 'err'}`;
}

function setStatus(msg: string, isError = false) {
  const el = $('status');
  if (!el) return;
  el.textContent = msg;
  el.style.color = isError ? '#b3261e' : '#137333';
}

async function loadConfig(): Promise<ClipperConfig> {
  const result = await chrome.storage.local.get(CONFIG_KEY);
  return (
    result[CONFIG_KEY] || {
      backendUrl: 'http://localhost:3001',
      apiKey: '',
      lang: 'vi',
    }
  );
}

async function saveConfig(config: ClipperConfig): Promise<void> {
  await chrome.storage.local.set({ [CONFIG_KEY]: config });
}

async function clearConfig(): Promise<void> {
  await chrome.storage.local.remove(CONFIG_KEY);
}

async function loadHistory(): Promise<LocalHistoryEntry[]> {
  const res = await chrome.storage.local.get(HISTORY_KEY);
  return Array.isArray(res[HISTORY_KEY]) ? res[HISTORY_KEY] : [];
}

async function appendHistory(entry: LocalHistoryEntry): Promise<void> {
  const prev = await loadHistory();
  const next = [entry, ...prev].slice(0, 10);
  await chrome.storage.local.set({ [HISTORY_KEY]: next });
  renderHistory(next);
}

function renderHistory(entries: LocalHistoryEntry[]) {
  const list = $('historyList');
  if (!list) return;
  list.innerHTML = '';
  if (entries.length === 0) {
    list.textContent = lang === 'vi' ? 'Chưa có mục nào.' : 'No clips yet.';
    return;
  }
  for (const e of entries) {
    const div = document.createElement('div');
    div.className = 'history-item';
    div.textContent = `${e.status}${e.score ? ` [AI ${e.score}]` : ''} · ${e.title.slice(0, 52)}`;
    list.appendChild(div);
  }
}

async function syncSources(backendUrl: string, apiKey: string, activeUrl?: string) {
  if (!backendUrl || !apiKey) {
    setConnectionBadge(false);
    return;
  }
  try {
    const res = await fetch(`${backendUrl}/public/v1/competitors/sources`, {
      headers: { Authorization: apiKey },
    });
    if (!res.ok) {
      setConnectionBadge(false);
      setStatus(
        lang === 'vi'
          ? `Xác thực thất bại (HTTP ${res.status}). Kiểm tra Clipper Key.`
          : `Authentication failed (HTTP ${res.status}). Check Clipper Key.`,
        true,
      );
      return;
    }
    const sources = (await res.json()) as RemoteSource[];
    loadedSources = Array.isArray(sources) ? sources : [];
    setConnectionBadge(true);

    const select = $('sourceSelect') as HTMLSelectElement | null;
    if (!select) return;
    select.innerHTML = `<option value="">${lang === 'vi' ? '-- Tự động / Không gắn nguồn --' : '-- Auto / No Source --'}</option>`;

    let matchedId = '';
    for (const s of loadedSources) {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = `${s.name} (${s.platform})`;
      select.appendChild(opt);

      if (
        !matchedId &&
        activeUrl &&
        s.sourceUrl &&
        activeUrl.toLowerCase().includes(s.sourceUrl.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/+$/, '').toLowerCase())
      ) {
        matchedId = s.id;
      }
    }
    if (matchedId) {
      select.value = matchedId;
    }
  } catch {
    setConnectionBadge(false);
  }
}

async function extractFromActiveTab(): Promise<string | undefined> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url) {
    setStatus(lang === 'vi' ? 'Không tìm thấy tab web đang mở.' : 'No active web tab found.', true);
    return undefined;
  }

  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const pageUrl = window.location.href;
        const getMeta = (key: string) =>
          (
            document.querySelector(`meta[property="${key}"]`) ||
            document.querySelector(`meta[name="${key}"]`)
          )
            ?.getAttribute('content')
            ?.trim() || undefined;

        const selected = window.getSelection()?.toString()?.trim() || '';
        const isFb = /facebook\.com|fb\.watch/i.test(pageUrl);
        let content = selected;
        let authorName =
          getMeta('author') || getMeta('article:author') || getMeta('og:site_name');
        const mediaUrls: string[] = [];

        if (isFb) {
          const authorEl =
            document.querySelector('h1') ||
            document.querySelector('[role="article"] strong a');
          if (authorEl?.textContent?.trim()) authorName = authorEl.textContent.trim();

          if (!content) {
            const nodes = Array.from(
              document.querySelectorAll(
                '[data-ad-preview="message"], [data-ad-comet-preview="message"], [role="article"] div[dir="auto"]',
              ),
            );
            const blocks = Array.from(
              new Set(
                nodes
                  .map((n) => n.textContent?.trim() || '')
                  .filter((t) => t.length >= 20),
              ),
            );
            content = blocks.slice(0, 6).join('\n\n');
          }

          document
            .querySelectorAll('[role="article"] img[src^="https://"]')
            .forEach((img) => {
              const src = (img as HTMLImageElement).src;
              if (src && !src.includes('emoji.php')) mediaUrls.push(src);
            });
        }

        if (!content) {
          const article =
            document.querySelector('article') || document.querySelector('main');
          content = [
            getMeta('og:description') || getMeta('description') || '',
            article?.textContent?.replace(/\s+/g, ' ').trim() || '',
          ]
            .filter(Boolean)
            .join('\n\n')
            .slice(0, 8000);
        }

        const ogImg = getMeta('og:image');
        if (ogImg) mediaUrls.unshift(ogImg);

        return {
          url: getMeta('og:url') || pageUrl,
          platform: isFb ? 'facebook' : 'web',
          authorName,
          title: getMeta('og:title') || document.title || content.slice(0, 120),
          content: content.trim(),
          mediaUrls: Array.from(new Set(mediaUrls)).slice(0, 10),
          publishedAt: getMeta('article:published_time'),
          clipperVersion: '2.2.0',
        } as ExtractedClipPayload;
      },
    });

    if (result) {
      currentClip = result;
      ($('clipTitle') as HTMLInputElement).value = result.title || '';
      ($('clipAuthor') as HTMLInputElement).value = result.authorName || '';
      ($('clipContent') as HTMLTextAreaElement).value = result.content || '';
      setStatus(
        lang === 'vi'
          ? `Đã trích xuất từ ${result.platform.toUpperCase()} (${result.mediaUrls.length} ảnh). Kiểm tra và bấm Lưu.`
          : `Extracted from ${result.platform.toUpperCase()} (${result.mediaUrls.length} media). Review & send.`,
      );
    }
    return tab.url;
  } catch (err: any) {
    setStatus(
      lang === 'vi'
        ? `Không thể đọc trang này (${err?.message || 'trang bị hạn chế'}). Bạn vẫn có thể dán nội dung thủ công.`
        : `Could not inspect page (${err?.message || 'restricted page'}). Paste content manually below.`,
      true,
    );
    return tab.url;
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  const cfg = await loadConfig();
  lang = cfg.lang || 'vi';
  applyLanguage();

  ($('backendUrl') as HTMLInputElement).value = cfg.backendUrl;
  ($('apiKey') as HTMLInputElement).value = cfg.apiKey;

  renderHistory(await loadHistory());

  const activeUrl = await extractFromActiveTab();
  await syncSources(cfg.backendUrl, cfg.apiKey, activeUrl);

  $('langToggle')?.addEventListener('click', async () => {
    lang = lang === 'vi' ? 'en' : 'vi';
    applyLanguage();
    const cur = await loadConfig();
    await saveConfig({ ...cur, lang });
    renderHistory(await loadHistory());
  });

  $('saveConfigBtn')?.addEventListener('click', async () => {
    const backendUrl = ($('backendUrl') as HTMLInputElement).value
      .trim()
      .replace(/\/+$/, '');
    const apiKey = ($('apiKey') as HTMLInputElement).value.trim();
    await saveConfig({ backendUrl, apiKey, lang });
    setStatus(lang === 'vi' ? 'Đang kiểm tra kết nối...' : 'Verifying connection...');
    await syncSources(backendUrl, apiKey, activeUrl);
  });

  $('clearConfigBtn')?.addEventListener('click', async () => {
    await clearConfig();
    ($('apiKey') as HTMLInputElement).value = '';
    setConnectionBadge(false);
    setStatus(lang === 'vi' ? 'Đã xóa Clipper Key khỏi trình duyệt.' : 'Clipper key cleared from browser.');
  });

  $('addSourceBtn')?.addEventListener('click', async () => {
    const backendUrl = ($('backendUrl') as HTMLInputElement).value.trim().replace(/\/+$/, '');
    const apiKey = ($('apiKey') as HTMLInputElement).value.trim();
    const authorName = ($('clipAuthor') as HTMLInputElement).value.trim();
    if (!backendUrl || !apiKey) {
      setStatus(lang === 'vi' ? 'Vui lòng lưu Backend URL & Clipper Key trước.' : 'Save Backend URL & Clipper Key first.', true);
      return;
    }
    const name = authorName || currentClip?.title || 'Facebook Competitor';
    try {
      const res = await fetch(`${backendUrl}/public/v1/competitors/sources`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: apiKey,
        },
        body: JSON.stringify({
          name,
          adapterType: 'BROWSER_CLIP',
          platform: currentClip?.platform || 'facebook',
          sourceUrl: currentClip?.url || activeUrl,
        }),
      });
      const created = await res.json();
      if (!res.ok) throw new Error(created?.message || 'Failed');
      await syncSources(backendUrl, apiKey, currentClip?.url || activeUrl);
      const select = $('sourceSelect') as HTMLSelectElement | null;
      if (select && created.id) select.value = created.id;
      setStatus(lang === 'vi' ? `Đã thêm nguồn "${created.name}".` : `Added source "${created.name}".`);
    } catch (err: any) {
      setStatus(err?.message || 'Could not create source', true);
    }
  });

  $('extractBtn')?.addEventListener('click', () => {
    extractFromActiveTab();
  });

  $('sendBtn')?.addEventListener('click', async () => {
    const backendUrl = ($('backendUrl') as HTMLInputElement).value
      .trim()
      .replace(/\/+$/, '');
    const apiKey = ($('apiKey') as HTMLInputElement).value.trim();
    const content = ($('clipContent') as HTMLTextAreaElement).value.trim();
    const title = ($('clipTitle') as HTMLInputElement).value.trim();
    const authorName = ($('clipAuthor') as HTMLInputElement).value.trim();
    const sourceId = ($('sourceSelect') as HTMLSelectElement)?.value || undefined;
    const autoAnalyze = Boolean(($('autoAnalyze') as HTMLInputElement)?.checked);

    if (!backendUrl || !apiKey) {
      setStatus(
        lang === 'vi'
          ? 'Vui lòng cấu hình URL Backend và Clipper Key trước.'
          : 'Please configure Backend URL and Clipper Key first.',
        true,
      );
      return;
    }
    if (!content) {
      setStatus(
        lang === 'vi' ? 'Nội dung bài viết không được trống.' : 'Post content is required.',
        true,
      );
      return;
    }

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const payload = {
      ...(currentClip || {
        url: tab?.url || 'https://facebook.com',
        platform: 'facebook',
        mediaUrls: [],
        clipperVersion: '2.2.0',
      }),
      sourceId,
      title: title || undefined,
      authorName: authorName || undefined,
      content,
      autoAnalyze,
      language: lang,
    };

    try {
      setStatus(lang === 'vi' ? 'Đang gửi vào Kho nội dung Postmill...' : 'Sending to Postmill Inbox...');
      const res = await fetch(`${backendUrl}/public/v1/competitors/clip`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: apiKey,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatus(`Lỗi (${res.status}): ${data?.message || 'Clip failed'}`, true);
        return;
      }

      const isDup = data.duplicates > 0 && data.inserted === 0;
      const statusLabel = isDup
        ? lang === 'vi'
          ? 'Trùng lặp'
          : 'Duplicate'
        : lang === 'vi'
          ? 'Đã lưu'
          : 'Saved';

      await appendHistory({
        title: title || authorName || payload.url,
        url: payload.url,
        status: statusLabel,
        score: data.analyzedScore ?? null,
        at: new Date().toISOString(),
      });

      if (isDup) {
        setStatus(
          lang === 'vi'
            ? 'Bài viết đã tồn tại trong Kho nội dung (tự động chống trùng).'
            : 'Already captured (deduplicated in Postmill Inbox).',
        );
      } else {
        setStatus(
          lang === 'vi'
            ? `Đã lưu thành công${data.analyzedScore ? ` · Điểm AI: ${data.analyzedScore}/100` : ''}.`
            : `Saved to Postmill Inbox${data.analyzedScore ? ` · AI Score: ${data.analyzedScore}/100` : ''}.`,
        );
      }
    } catch (err: any) {
      setStatus(`Network error: ${err?.message || 'Check Postmill URL'}`, true);
    }
  });

  void extractActivePageClip;
});
