import { ref, reactive, computed, onMounted } from 'vue';
import { addToast } from '../store.js';

const PAGE_SIZE = 48;

const SPICE_OPTIONS = [
  { value: 'neutral', label: 'Grzeczne (neutral)' },
  { value: 'funny', label: 'Śmieszne (funny)' },
  { value: 'unhinged', label: 'Hardcore (unhinged)' },
];

function spiceLabel(spice) {
  const s = String(spice || 'neutral').toLowerCase();
  if (s === 'funny') return 'Śmieszne';
  if (s === 'unhinged') return 'Hardcore';
  return 'Grzeczne';
}

function packClass(packId) {
  const p = String(packId || '').toLowerCase();
  if (p.includes('jp2') || p.includes('jkm')) return 'pack-jp2_jkm';
  if (p === 'neutral') return 'pack-neutral';
  if (p === 'funny') return 'pack-funny';
  if (p === 'unhinged') return 'pack-unhinged';
  return 'pack-custom';
}

function isCustomCard(card, packMap) {
  if (!card) return false;
  if (typeof card.isCustom === 'boolean') return card.isCustom;
  if (typeof card.custom === 'boolean') return card.custom;
  const packInfo = packMap[card.pack];
  if (packInfo && typeof packInfo.isCustom === 'boolean') return packInfo.isCustom;
  if (packInfo && typeof packInfo.builtIn === 'boolean') return !packInfo.builtIn;
  const idStr = String(card.id || '').toLowerCase();
  const packStr = String(card.pack || '').toLowerCase();
  return idStr.startsWith('custom') || packStr === 'custom' || packStr.startsWith('custom_') || packStr.startsWith('pyx_');
}

function isCustomPack(pack) {
  if (!pack) return false;
  if (typeof pack.isCustom === 'boolean') return pack.isCustom;
  if (typeof pack.custom === 'boolean') return pack.custom;
  if (typeof pack.builtIn === 'boolean') return !pack.builtIn;
  const id = String(pack.id || pack.packId || '').toLowerCase();
  return !['neutral', 'funny', 'unhinged', 'jp2_jkm', 'core', 'base', 'pl_core'].includes(id);
}

export default {
  name: 'DeckEditorView',
  setup() {
    const activeTab = ref('browse');
    const loading = ref(false);
    const loadError = ref('');
    const deck = ref({
      packs: [],
      blackCount: 0,
      whiteCount: 0,
      black: [],
      white: [],
      spiceCounts: {
        black: { neutral: 0, funny: 0, unhinged: 0 },
        white: { neutral: 0, funny: 0, unhinged: 0 },
      },
    });

    // Filters
    const filterType = ref('all'); // 'all' | 'black' | 'white'
    const filterPack = ref('all');
    const filterSpice = ref('all');
    const filterCustomOnly = ref(false);
    const searchQuery = ref('');
    const page = ref(1);

    // Add black card form
    const newBlack = reactive({
      text: '',
      pick: 1,
      spice: 'funny',
      pack: 'custom',
      context: '',
      slotType: 'question',
    });
    const savingBlack = ref(false);

    // Add white card form
    const newWhite = reactive({
      text: '',
      spice: 'funny',
      pack: 'custom',
      context: '',
      form: 'noun_phrase',
    });
    const savingWhite = ref(false);

    // Import PYX form
    const importForm = reactive({
      packName: '',
      packId: '',
      spice: 'funny',
      json: '',
    });
    const importing = ref(false);
    const dragOver = ref(false);
    const fileInputRef = ref(null);

    // Export selection
    const selectedExportPacks = ref([]);

    // Confirm modal state
    const confirmModal = ref(null); // { title, message, onConfirm, busy }

    const normalizedPacks = computed(() => {
      const list = Array.isArray(deck.value.packs) ? deck.value.packs : [];
      return list.map((p) => {
        if (typeof p === 'string') {
          return { id: p, name: p, isCustom: isCustomPack({ id: p }) };
        }
        const id = p.id || p.packId || p.code || '';
        const name = p.name || p.title || id;
        return {
          ...p,
          id,
          name,
          isCustom: isCustomPack(p),
        };
      });
    });

    const packMap = computed(() => {
      const map = {};
      for (const p of normalizedPacks.value) {
        if (p.id) map[p.id] = p;
      }
      return map;
    });

    const packCardCounts = computed(() => {
      const counts = {};
      const blacks = Array.isArray(deck.value.black) ? deck.value.black : [];
      const whites = Array.isArray(deck.value.white) ? deck.value.white : [];
      for (const c of blacks) {
        const k = c.pack || 'default';
        if (!counts[k]) counts[k] = { black: 0, white: 0 };
        counts[k].black += 1;
      }
      for (const c of whites) {
        const k = c.pack || 'default';
        if (!counts[k]) counts[k] = { black: 0, white: 0 };
        counts[k].white += 1;
      }
      return counts;
    });

    const spiceTotals = computed(() => {
      const sc = deck.value.spiceCounts || {};
      const b = sc.black || {};
      const w = sc.white || {};
      const neutral = (b.neutral || 0) + (w.neutral || 0);
      const funny = (b.funny || 0) + (w.funny || 0);
      const unhinged = (b.unhinged || 0) + (w.unhinged || 0);
      const total = Math.max(1, neutral + funny + unhinged);
      return {
        neutral,
        funny,
        unhinged,
        neutralPct: (neutral / total) * 100,
        funnyPct: (funny / total) * 100,
        unhingedPct: (unhinged / total) * 100,
      };
    });

    const allCards = computed(() => {
      const map = packMap.value;
      const blacks = (Array.isArray(deck.value.black) ? deck.value.black : []).map((c) => ({
        ...c,
        _type: 'black',
        _custom: isCustomCard(c, map),
      }));
      const whites = (Array.isArray(deck.value.white) ? deck.value.white : []).map((c) => ({
        ...c,
        _type: 'white',
        _custom: isCustomCard(c, map),
      }));
      return [...blacks, ...whites];
    });

    const filteredCards = computed(() => {
      const q = searchQuery.value.trim().toLowerCase();
      return allCards.value.filter((c) => {
        if (filterType.value !== 'all' && c._type !== filterType.value) return false;
        if (filterPack.value !== 'all' && String(c.pack || '') !== filterPack.value) return false;
        if (filterSpice.value !== 'all' && String(c.spice || 'neutral').toLowerCase() !== filterSpice.value) return false;
        if (filterCustomOnly.value && !c._custom) return false;
        if (q) {
          const ctxText = Array.isArray(c.context) ? c.context.join(' ') : (c.context || '');
          const hay = `${c.text || ''} ${c.pack || ''} ${ctxText} ${c.id || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    });

    const totalPages = computed(() => Math.max(1, Math.ceil(filteredCards.value.length / PAGE_SIZE)));

    const pagedCards = computed(() => {
      const safePage = Math.min(Math.max(1, page.value), totalPages.value);
      const start = (safePage - 1) * PAGE_SIZE;
      return filteredCards.value.slice(start, start + PAGE_SIZE);
    });

    const resetPage = () => {
      page.value = 1;
    };

    const loadDecks = async () => {
      loading.value = true;
      loadError.value = '';
      try {
        const res = await fetch('/api/decks', { cache: 'no-store' });
        if (!res.ok) {
          loadError.value = 'Nie udało się pobrać talii z serwera.';
          return;
        }
        const data = await res.json();
        deck.value = data;
      } catch {
        loadError.value = 'Błąd połączenia z lokalnym serwerem.';
      } finally {
        loading.value = false;
      }
    };

    const packDisplayName = (packId) => {
      const found = packMap.value[packId];
      return found ? found.name : (packId || 'ogólna');
    };

    const addBlackCard = async () => {
      const text = newBlack.text.trim();
      if (!text) {
        addToast('Wpisz treść czarnej karty.', 'warning');
        return;
      }
      savingBlack.value = true;
      const contextList = newBlack.context
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      try {
        const res = await fetch('/api/decks/cards/black', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text,
            pick: Number(newBlack.pick) || 1,
            spice: newBlack.spice,
            pack: newBlack.pack.trim() || 'custom',
            context: contextList,
            slotType: newBlack.slotType.trim() || 'question',
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          addToast(data.error || data.message || 'Nie udało się dodać czarnej karty.', 'error');
          return;
        }
        newBlack.text = '';
        newBlack.context = '';
        addToast('Dodano czarną kartę do talii!', 'success');
        await loadDecks();
      } catch {
        addToast('Błąd zapisu czarnej karty.', 'error');
      } finally {
        savingBlack.value = false;
      }
    };

    const addWhiteCard = async () => {
      const text = newWhite.text.trim();
      if (!text) {
        addToast('Wpisz treść białej karty.', 'warning');
        return;
      }
      savingWhite.value = true;
      const contextList = newWhite.context
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      try {
        const res = await fetch('/api/decks/cards/white', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text,
            spice: newWhite.spice,
            pack: newWhite.pack.trim() || 'custom',
            context: contextList,
            form: newWhite.form.trim() || 'noun_phrase',
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          addToast(data.error || data.message || 'Nie udało się dodać białej karty.', 'error');
          return;
        }
        newWhite.text = '';
        newWhite.context = '';
        addToast('Dodano białą kartę do talii!', 'success');
        await loadDecks();
      } catch {
        addToast('Błąd zapisu białej karty.', 'error');
      } finally {
        savingWhite.value = false;
      }
    };

    const requestDeleteCard = (card) => {
      const typeLabel = card._type === 'black' ? 'czarną' : 'białą';
      confirmModal.value = {
        title: `Usunąć kartę ${typeLabel}?`,
        message: card.text,
        busy: false,
        onConfirm: async () => {
          const res = await fetch(
            `/api/decks/cards/${encodeURIComponent(card._type)}/${encodeURIComponent(card.id)}`,
            { method: 'DELETE' }
          );
          if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            addToast(data.error || data.message || 'Nie udało się usunąć karty (może być wbudowana).', 'error');
            return;
          }
          addToast('Usunięto kartę.', 'info');
          await loadDecks();
        },
      };
    };

    const requestDeletePack = (pack) => {
      confirmModal.value = {
        title: `Usunąć całą paczkę „${pack.name}”?`,
        message: `Spowoduje to trwałe usunięcie paczki (${pack.id}) wraz z jej własnymi kartami.`,
        busy: false,
        onConfirm: async () => {
          const res = await fetch(`/api/decks/packs/${encodeURIComponent(pack.id)}`, {
            method: 'DELETE',
          });
          if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            addToast(data.error || data.message || 'Nie udało się usunąć paczki.', 'error');
            return;
          }
          addToast(`Usunięto paczkę „${pack.name}”.`, 'info');
          if (filterPack.value === pack.id) {
            filterPack.value = 'all';
          }
          selectedExportPacks.value = selectedExportPacks.value.filter((id) => id !== pack.id);
          await loadDecks();
        },
      };
    };

    const runConfirmModal = async () => {
      if (!confirmModal.value || confirmModal.value.busy) return;
      confirmModal.value.busy = true;
      try {
        await confirmModal.value.onConfirm();
      } catch {
        addToast('Operacja nie powiodła się.', 'error');
      } finally {
        confirmModal.value = null;
      }
    };

    const closeConfirmModal = () => {
      if (confirmModal.value && confirmModal.value.busy) return;
      confirmModal.value = null;
    };

    const readJsonFile = (file) => {
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        importForm.json = String(reader.result || '');
        if (!importForm.packName && file.name) {
          const base = file.name.replace(/\.json$/i, '').replace(/[_-]+/g, ' ').trim();
          importForm.packName = base;
          if (!importForm.packId) {
            importForm.packId = base
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '_')
              .replace(/^_|_$/g, '')
              .slice(0, 32);
          }
        }
        addToast(`Wczytano plik: ${file.name}`, 'info');
      };
      reader.onerror = () => {
        addToast('Nie udało się odczytać pliku JSON.', 'error');
      };
      reader.readAsText(file, 'utf-8');
    };

    const onFilePick = (event) => {
      const file = event.target.files && event.target.files[0];
      readJsonFile(file);
      event.target.value = '';
    };

    const onDropFile = (event) => {
      dragOver.value = false;
      const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
      if (file) readJsonFile(file);
    };

    const submitImport = async () => {
      const jsonText = importForm.json.trim();
      if (!jsonText) {
        addToast('Wklej zawartość JSON lub wybierz plik paczki PYX.', 'warning');
        return;
      }
      try {
        JSON.parse(jsonText);
      } catch {
        addToast('Wklejony tekst nie jest poprawnym plikiem JSON.', 'error');
        return;
      }
      importing.value = true;
      try {
        const res = await fetch('/api/decks/import-pyx', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            json: jsonText,
            packName: importForm.packName.trim(),
            packId: importForm.packId.trim(),
            spice: importForm.spice,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          addToast(data.error || data.message || 'Import nie powiódł się.', 'error');
          return;
        }
        const addedBlack = data.addedBlack ?? data.blackAdded ?? data.blackCount;
        const addedWhite = data.addedWhite ?? data.whiteAdded ?? data.whiteCount;
        const details =
          addedBlack !== undefined || addedWhite !== undefined
            ? ` (+${addedBlack || 0} czarnych, +${addedWhite || 0} białych)`
            : '';
        addToast(`Zaimportowano paczkę PYX!${details}`, 'success', 5000);
        importForm.json = '';
        await loadDecks();
      } catch {
        addToast('Błąd połączenia podczas importu paczki.', 'error');
      } finally {
        importing.value = false;
      }
    };

    const toggleExportPack = (packId) => {
      const idx = selectedExportPacks.value.indexOf(packId);
      if (idx >= 0) {
        selectedExportPacks.value.splice(idx, 1);
      } else {
        selectedExportPacks.value.push(packId);
      }
    };

    const downloadExport = (packsList = null) => {
      const chosen = Array.isArray(packsList) ? packsList : selectedExportPacks.value;
      const qs = chosen.length ? `?packs=${encodeURIComponent(chosen.join(','))}` : '';
      const url = `/api/decks/export-pyx${qs}`;
      const a = document.createElement('a');
      a.href = url;
      a.download = chosen.length === 1 ? `karty-${chosen[0]}.json` : 'karty-pyx-export.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      addToast('Rozpoczęto pobieranie pliku eksportu PYX.', 'info');
    };

    const clearFilters = () => {
      filterType.value = 'all';
      filterPack.value = 'all';
      filterSpice.value = 'all';
      filterCustomOnly.value = false;
      searchQuery.value = '';
      page.value = 1;
    };

    onMounted(() => {
      loadDecks();
    });

    return {
      activeTab,
      loading,
      loadError,
      deck,
      SPICE_OPTIONS,
      spiceLabel,
      packClass,
      normalizedPacks,
      packCardCounts,
      packDisplayName,
      spiceTotals,
      filterType,
      filterPack,
      filterSpice,
      filterCustomOnly,
      searchQuery,
      page,
      totalPages,
      filteredCards,
      pagedCards,
      resetPage,
      clearFilters,
      loadDecks,
      newBlack,
      savingBlack,
      addBlackCard,
      newWhite,
      savingWhite,
      addWhiteCard,
      requestDeleteCard,
      requestDeletePack,
      confirmModal,
      runConfirmModal,
      closeConfirmModal,
      importForm,
      importing,
      dragOver,
      fileInputRef,
      onFilePick,
      onDropFile,
      submitImport,
      selectedExportPacks,
      toggleExportPack,
      downloadExport,
    };
  },
  template: `
    <div class="editor-shell fade-up">
      <div class="editor-header">
        <div>
          <h1>Edytor kart &amp; Import PYX</h1>
          <div class="row-wrap" style="margin-top: 8px;">
            <span class="badge badge-muted">⬛ {{ deck.blackCount }} czarnych</span>
            <span class="badge badge-muted">⬜ {{ deck.whiteCount }} białych</span>
            <span class="badge badge-neutral">Grzeczne: {{ spiceTotals.neutral }}</span>
            <span class="badge badge-funny">Śmieszne: {{ spiceTotals.funny }}</span>
            <span class="badge badge-unhinged">Hardcore: {{ spiceTotals.unhinged }}</span>
          </div>
        </div>
        <div class="row-wrap">
          <button type="button" class="btn btn-secondary btn-sm" @click="loadDecks" :disabled="loading">
            {{ loading ? 'Odświeżanie…' : 'Odśwież' }}
          </button>
          <button type="button" class="btn btn-gold btn-sm" @click="downloadExport([])">
            Eksportuj wszystko (.json)
          </button>
        </div>
      </div>

      <div class="spice-bar" title="Rozkład ostrości wszystkich kart">
        <div class="spice-segment-neutral" :style="{ width: spiceTotals.neutralPct + '%' }"></div>
        <div class="spice-segment-funny" :style="{ width: spiceTotals.funnyPct + '%' }"></div>
        <div class="spice-segment-unhinged" :style="{ width: spiceTotals.unhingedPct + '%' }"></div>
      </div>

      <div class="tabs" role="tablist">
        <button
          type="button"
          class="tab-btn"
          :class="{ active: activeTab === 'browse' }"
          @click="activeTab = 'browse'"
          role="tab"
        >
          Przeglądaj ({{ filteredCards.length }})
        </button>
        <button
          type="button"
          class="tab-btn"
          :class="{ active: activeTab === 'add' }"
          @click="activeTab = 'add'"
          role="tab"
        >
          + Dodaj kartę
        </button>
        <button
          type="button"
          class="tab-btn"
          :class="{ active: activeTab === 'packs' }"
          @click="activeTab = 'packs'"
          role="tab"
        >
          Paczki ({{ normalizedPacks.length }})
        </button>
        <button
          type="button"
          class="tab-btn"
          :class="{ active: activeTab === 'pyx' }"
          @click="activeTab = 'pyx'"
          role="tab"
        >
          Import / Eksport PYX
        </button>
      </div>

      <div v-if="loadError" class="card-panel" style="border-color: rgba(239, 68, 68, 0.5);">
        <strong style="color: #f87171;">{{ loadError }}</strong>
      </div>

      <!-- TAB: BROWSE -->
      <section v-if="activeTab === 'browse'" class="stack">
        <div class="card-panel stack">
          <div class="editor-toolbar">
            <input
              v-model="searchQuery"
              @input="resetPage"
              class="input"
              type="search"
              placeholder="Szukaj w treści kart, kontekście, paczce…"
            >
            <select v-model="filterPack" @change="resetPage" class="select">
              <option value="all">Wszystkie paczki</option>
              <option v-for="p in normalizedPacks" :key="p.id" :value="p.id">
                {{ p.name }} ({{ p.id }})
              </option>
            </select>
            <select v-model="filterSpice" @change="resetPage" class="select">
              <option value="all">Każda ostrość</option>
              <option v-for="opt in SPICE_OPTIONS" :key="opt.value" :value="opt.value">
                {{ opt.label }}
              </option>
            </select>
            <button type="button" class="btn btn-ghost btn-sm" @click="clearFilters">
              Wyczyść
            </button>
          </div>

          <div class="row-between">
            <div class="tabs">
              <button type="button" class="tab-btn" :class="{ active: filterType === 'all' }" @click="filterType = 'all'; resetPage()">
                Wszystkie
              </button>
              <button type="button" class="tab-btn" :class="{ active: filterType === 'black' }" @click="filterType = 'black'; resetPage()">
                ⬛ Czarne
              </button>
              <button type="button" class="tab-btn" :class="{ active: filterType === 'white' }" @click="filterType = 'white'; resetPage()">
                ⬜ Białe
              </button>
            </div>

            <label class="row" style="cursor: pointer; font-size: 0.88rem; color: var(--text-muted);">
              <input v-model="filterCustomOnly" @change="resetPage" type="checkbox">
              <span>Tylko własne / importowane</span>
            </label>
          </div>
        </div>

        <div v-if="!filteredCards.length && !loading" class="card-panel text-center text-muted">
          Brak kart spełniających wybrane filtry.
        </div>

        <div v-else class="editor-cards-grid">
          <article
            v-for="card in pagedCards"
            :key="card._type + '-' + card.id"
            class="editor-card-item"
            :class="card._type === 'black' ? 'is-black' : 'is-white'"
          >
            <div class="editor-card-text">{{ card.text }}</div>
            <div class="editor-card-foot">
              <div class="card-meta-badges">
                <span v-if="card._type === 'black' && (card.pick || 1) > 1" class="pick-badge">
                  PICK {{ card.pick }}
                </span>
                <span class="spice-badge" :class="'spice-' + (card.spice || 'neutral')">
                  {{ spiceLabel(card.spice) }}
                </span>
                <span class="pack-badge" :class="packClass(card.pack)">
                  {{ packDisplayName(card.pack) }}
                </span>
              </div>
              <button
                v-if="card._custom"
                type="button"
                class="btn btn-danger btn-sm"
                style="padding: 4px 9px; font-size: 0.76rem;"
                @click="requestDeleteCard(card)"
                title="Usuń własną kartę"
              >
                Usuń
              </button>
            </div>
          </article>
        </div>

        <div v-if="totalPages > 1" class="pagination-bar">
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            :disabled="page <= 1"
            @click="page -= 1"
          >
            ← Poprzednia
          </button>
          <span class="mono text-muted">Strona {{ page }} / {{ totalPages }}</span>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            :disabled="page >= totalPages"
            @click="page += 1"
          >
            Następna →
          </button>
        </div>
      </section>

      <!-- TAB: ADD CARD -->
      <section v-else-if="activeTab === 'add'" class="editor-form-grid">
        <form class="card-panel stack" @submit.prevent="addBlackCard">
          <div class="row-between">
            <h2 style="margin: 0; font-size: 1.25rem;">⬛ Nowa czarna karta</h2>
            <span class="badge badge-muted">Pytanie / zdanie</span>
          </div>

          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" for="new-black-text">Treść karty (użyj ____ dla luk)</label>
            <textarea
              id="new-black-text"
              v-model="newBlack.text"
              class="textarea"
              placeholder="np. Co sprawiło, że wujek wyleciał z wigilii? ____."
              maxlength="320"
            ></textarea>
          </div>

          <div class="editor-row-3">
            <div class="form-group" style="margin-bottom: 0;">
              <label class="form-label" for="new-black-pick">Pick</label>
              <select id="new-black-pick" v-model.number="newBlack.pick" class="select">
                <option :value="1">1 karta</option>
                <option :value="2">2 karty</option>
                <option :value="3">3 karty</option>
              </select>
            </div>
            <div class="form-group" style="margin-bottom: 0;">
              <label class="form-label" for="new-black-spice">Ostrość</label>
              <select id="new-black-spice" v-model="newBlack.spice" class="select">
                <option v-for="opt in SPICE_OPTIONS" :key="opt.value" :value="opt.value">
                  {{ opt.label }}
                </option>
              </select>
            </div>
            <div class="form-group" style="margin-bottom: 0;">
              <label class="form-label" for="new-black-slot">Typ luki</label>
              <input id="new-black-slot" v-model="newBlack.slotType" class="input" type="text" placeholder="question">
            </div>
          </div>

          <div class="editor-row-2">
            <div class="form-group" style="margin-bottom: 0;">
              <label class="form-label" for="new-black-pack">Paczka (id)</label>
              <input id="new-black-pack" v-model="newBlack.pack" class="input" type="text" placeholder="custom">
            </div>
            <div class="form-group" style="margin-bottom: 0;">
              <label class="form-label" for="new-black-context">Kontekst / tagi (po przecinku)</label>
              <input id="new-black-context" v-model="newBlack.context" class="input" type="text" placeholder="np. domówka, praca">
            </div>
          </div>

          <button type="submit" class="btn btn-primary btn-block" :disabled="savingBlack">
            {{ savingBlack ? 'Zapisywanie…' : 'Dodaj czarną kartę' }}
          </button>
        </form>

        <form class="card-panel stack" @submit.prevent="addWhiteCard">
          <div class="row-between">
            <h2 style="margin: 0; font-size: 1.25rem;">⬜ Nowa biała karta</h2>
            <span class="badge badge-muted">Odpowiedź</span>
          </div>

          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" for="new-white-text">Treść karty</label>
            <textarea
              id="new-white-text"
              v-model="newWhite.text"
              class="textarea"
              placeholder="np. Zapach bigosu na klatce schodowej o 6 rano."
              maxlength="220"
            ></textarea>
          </div>

          <div class="editor-row-2">
            <div class="form-group" style="margin-bottom: 0;">
              <label class="form-label" for="new-white-spice">Ostrość</label>
              <select id="new-white-spice" v-model="newWhite.spice" class="select">
                <option v-for="opt in SPICE_OPTIONS" :key="opt.value" :value="opt.value">
                  {{ opt.label }}
                </option>
              </select>
            </div>
            <div class="form-group" style="margin-bottom: 0;">
              <label class="form-label" for="new-white-form">Forma gramatyczna</label>
              <input id="new-white-form" v-model="newWhite.form" class="input" type="text" placeholder="noun_phrase">
            </div>
          </div>

          <div class="editor-row-2">
            <div class="form-group" style="margin-bottom: 0;">
              <label class="form-label" for="new-white-pack">Paczka (id)</label>
              <input id="new-white-pack" v-model="newWhite.pack" class="input" type="text" placeholder="custom">
            </div>
            <div class="form-group" style="margin-bottom: 0;">
              <label class="form-label" for="new-white-context">Kontekst / tagi (po przecinku)</label>
              <input id="new-white-context" v-model="newWhite.context" class="input" type="text" placeholder="np. praca, impreza">
            </div>
          </div>

          <button type="submit" class="btn btn-gold btn-block" :disabled="savingWhite">
            {{ savingWhite ? 'Zapisywanie…' : 'Dodaj białą kartę' }}
          </button>
        </form>
      </section>

      <!-- TAB: PACKS -->
      <section v-else-if="activeTab === 'packs'" class="card-panel stack">
        <h2 style="margin: 0; font-size: 1.25rem;">Zainstalowane paczki</h2>
        <div class="pack-manage-list">
          <div v-for="p in normalizedPacks" :key="p.id" class="pack-manage-item">
            <div class="stack" style="gap: 4px;">
              <div class="row-wrap">
                <strong style="font-size: 1rem;">{{ p.name }}</strong>
                <span class="pack-badge" :class="packClass(p.id)">{{ p.id }}</span>
                <span v-if="p.isCustom" class="badge badge-custom">Własna</span>
                <span v-else class="badge badge-muted">Wbudowana</span>
              </div>
              <span class="form-hint">
                ⬛ {{ p.blackCount ?? (packCardCounts[p.id]?.black || 0) }} czarnych
                • ⬜ {{ p.whiteCount ?? (packCardCounts[p.id]?.white || 0) }} białych
              </span>
            </div>

            <div class="row-wrap">
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                @click="downloadExport([p.id])"
              >
                Eksport .json
              </button>
              <button
                v-if="p.isCustom"
                type="button"
                class="btn btn-danger btn-sm"
                @click="requestDeletePack(p)"
              >
                Usuń paczkę
              </button>
            </div>
          </div>
        </div>
      </section>

      <!-- TAB: PYX IMPORT / EXPORT -->
      <section v-else-if="activeTab === 'pyx'" class="editor-form-grid">
        <form class="card-panel stack" @submit.prevent="submitImport">
          <h2 style="margin: 0; font-size: 1.25rem;">Import paczki PYX / JSON Against Humanity</h2>
          <p class="form-hint" style="margin: 0;">
            Obsługuje formaty Pretend You're Xyzzy (PYX), JSON Against Humanity oraz Bloob.io.
            Plik możesz upuścić poniżej albo wkleić JSON ręcznie.
          </p>

          <div
            class="import-dropzone"
            :class="{ 'is-dragover': dragOver }"
            @dragover.prevent="dragOver = true"
            @dragleave.prevent="dragOver = false"
            @drop.prevent="onDropFile"
          >
            <input
              ref="fileInputRef"
              type="file"
              accept=".json,application/json"
              class="sr-only"
              @change="onFilePick"
            >
            <div class="stack" style="align-items: center; gap: 8px;">
              <strong>Upuść plik .json tutaj</strong>
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                @click="fileInputRef && fileInputRef.click()"
              >
                Wybierz plik z dysku
              </button>
            </div>
          </div>

          <div class="editor-row-3">
            <div class="form-group" style="margin-bottom: 0;">
              <label class="form-label" for="pyx-name">Nazwa paczki</label>
              <input id="pyx-name" v-model="importForm.packName" class="input" type="text" placeholder="Moja paczka PYX">
            </div>
            <div class="form-group" style="margin-bottom: 0;">
              <label class="form-label" for="pyx-id">ID paczki</label>
              <input id="pyx-id" v-model="importForm.packId" class="input" type="text" placeholder="moja_paczka">
            </div>
            <div class="form-group" style="margin-bottom: 0;">
              <label class="form-label" for="pyx-spice">Domyślna ostrość</label>
              <select id="pyx-spice" v-model="importForm.spice" class="select">
                <option v-for="opt in SPICE_OPTIONS" :key="opt.value" :value="opt.value">
                  {{ opt.label }}
                </option>
              </select>
            </div>
          </div>

          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" for="pyx-json">Zawartość JSON</label>
            <textarea
              id="pyx-json"
              v-model="importForm.json"
              class="textarea mono"
              style="min-height: 180px; font-size: 0.84rem;"
              placeholder='{"name":"Moja paczka","black":[{"text":"____?","pick":1}],"white":["Odpowiedź"]}'
            ></textarea>
          </div>

          <button type="submit" class="btn btn-gold btn-block" :disabled="importing">
            {{ importing ? 'Importowanie…' : 'Zaimportuj paczkę do talii' }}
          </button>
        </form>

        <div class="card-panel stack">
          <h2 style="margin: 0; font-size: 1.25rem;">Eksport do formatu PYX (.json)</h2>
          <p class="form-hint" style="margin: 0;">
            Zaznacz wybrane paczki do wyeksportowania. Jeśli nic nie zaznaczysz, wyeksportujesz wszystkie.
          </p>

          <div class="stack" style="gap: 8px; max-height: 320px; overflow-y: auto;">
            <label
              v-for="p in normalizedPacks"
              :key="'exp-' + p.id"
              class="toggle-row"
              style="padding: 9px 12px;"
            >
              <div class="toggle-row-text">
                <span class="toggle-row-title">{{ p.name }}</span>
                <span class="toggle-row-desc">
                  {{ p.id }} • {{ p.blackCount ?? (packCardCounts[p.id]?.black || 0) }} czarnych /
                  {{ p.whiteCount ?? (packCardCounts[p.id]?.white || 0) }} białych
                </span>
              </div>
              <input
                type="checkbox"
                :checked="selectedExportPacks.includes(p.id)"
                @change="toggleExportPack(p.id)"
              >
            </label>
          </div>

          <button type="button" class="btn btn-primary btn-block" @click="downloadExport()">
            {{ selectedExportPacks.length ? 'Pobierz wybrane paczki (' + selectedExportPacks.length + ')' : 'Pobierz wszystkie paczki (.json)' }}
          </button>
        </div>
      </section>

      <!-- CONFIRM MODAL -->
      <div v-if="confirmModal" class="modal-backdrop" @click.self="closeConfirmModal">
        <div class="modal-card" role="dialog" aria-modal="true">
          <div class="modal-header">
            <h3>{{ confirmModal.title }}</h3>
            <button type="button" class="btn btn-ghost btn-icon" @click="closeConfirmModal">×</button>
          </div>
          <p class="text-muted" style="margin: 0; white-space: pre-wrap;">{{ confirmModal.message }}</p>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" @click="closeConfirmModal" :disabled="confirmModal.busy">
              Anuluj
            </button>
            <button type="button" class="btn btn-danger" @click="runConfirmModal" :disabled="confirmModal.busy">
              {{ confirmModal.busy ? 'Usuwanie…' : 'Usuń' }}
            </button>
          </div>
        </div>
      </div>
    </div>
  `,
};
