import { computed } from 'vue';

const SPICE_META = [
  { id: 'neutral', label: 'Grzeczne', desc: 'Lekki, rodzinny humor', cls: 'is-neutral' },
  { id: 'funny', label: 'Śmieszne', desc: 'Ostra ironia i polskie realia', cls: 'is-funny' },
  { id: 'unhinged', label: 'Hardcore', desc: 'Bez hamulców i poprawności', cls: 'is-unhinged' },
];

function packAccentClass(packId) {
  const id = String(packId || '').toLowerCase();
  if (id.includes('jp2') || id.includes('jkm')) return 'pack-accent-jp2';
  if (id === 'neutral') return 'pack-accent-neutral';
  if (id === 'funny') return 'pack-accent-funny';
  if (id === 'unhinged') return 'pack-accent-unhinged';
  return '';
}

function packBadgeClass(packId) {
  const id = String(packId || '').toLowerCase();
  if (id.includes('jp2') || id.includes('jkm')) return 'pack-jp2_jkm';
  if (id === 'neutral') return 'pack-neutral';
  if (id === 'funny') return 'pack-funny';
  if (id === 'unhinged') return 'pack-unhinged';
  return 'pack-custom';
}

export default {
  name: 'LobbySettings',
  props: {
    settings: {
      type: Object,
      required: true,
    },
    packs: {
      type: Array,
      default: () => [],
    },
    editable: {
      type: Boolean,
      default: false,
    },
  },
  emits: ['update'],
  setup(props, { emit }) {
    const normalizedSettings = computed(() => {
      const s = props.settings || {};
      return {
        enabledPacks: Array.isArray(s.enabledPacks)
          ? [...s.enabledPacks]
          : ['neutral', 'funny', 'unhinged', 'jp2_jkm'],
        allowedSpices: Array.isArray(s.allowedSpices)
          ? [...s.allowedSpices]
          : ['neutral', 'funny', 'unhinged'],
        targetScore: Number.isFinite(Number(s.targetScore)) ? Number(s.targetScore) : 7,
        handSize: Number.isFinite(Number(s.handSize)) ? Number(s.handSize) : 10,
        roundTimerSeconds: Number.isFinite(Number(s.roundTimerSeconds)) ? Number(s.roundTimerSeconds) : 60,
        enableRando: Boolean(s.enableRando),
        enablePick2And3: s.enablePick2And3 !== undefined ? Boolean(s.enablePick2And3) : true,
        blankCardsPerPlayer: Number.isFinite(Number(s.blankCardsPerPlayer)) ? Number(s.blankCardsPerPlayer) : 1,
        mulliganMode: s.mulliganMode || 'free_once',
        judgingMode: s.judgingMode || 'czar',
        autoRevealOnTv: Boolean(s.autoRevealOnTv),
      };
    });

    const normalizedPacks = computed(() => {
      const list = Array.isArray(props.packs) ? props.packs : [];
      if (list.length > 0) {
        return list.map((p) => {
          if (typeof p === 'string') {
            return { id: p, name: p, description: '', isCustom: false };
          }
          return {
            id: p.id || '',
            name: p.name || p.id || '',
            description: p.description || '',
            isCustom: Boolean(p.isCustom),
          };
        });
      }
      return [
        { id: 'neutral', name: 'Neutralna', description: 'Klasyczne karty imprezowe', isCustom: false },
        { id: 'funny', name: 'Śmieszna', description: 'Absurd i polska codzienność', isCustom: false },
        { id: 'unhinged', name: 'Unhinged', description: 'Czarny humor bez litości', isCustom: false },
        { id: 'jp2_jkm', name: 'JP2 & JKM', description: 'Kremówkowe złoto i protokół 4,76%', isCustom: false },
      ];
    });

    const emitPatch = (patch) => {
      if (!props.editable) return;
      const next = {
        ...normalizedSettings.value,
        enabledPacks: [...normalizedSettings.value.enabledPacks],
        allowedSpices: [...normalizedSettings.value.allowedSpices],
        ...patch,
      };
      emit('update', next);
    };

    const togglePack = (packId) => {
      if (!props.editable) return;
      const current = new Set(normalizedSettings.value.enabledPacks);
      if (current.has(packId)) {
        if (current.size <= 1) return; // keep at least one pack selected
        current.delete(packId);
      } else {
        current.add(packId);
      }
      emitPatch({ enabledPacks: Array.from(current) });
    };

    const toggleSpice = (spiceId) => {
      if (!props.editable) return;
      const current = new Set(normalizedSettings.value.allowedSpices);
      if (current.has(spiceId)) {
        if (current.size <= 1) return; // keep at least one spice level selected
        current.delete(spiceId);
      } else {
        current.add(spiceId);
      }
      emitPatch({ allowedSpices: Array.from(current) });
    };

    const updateNumber = (key, value, min, max) => {
      if (!props.editable) return;
      const num = Number(value);
      if (!Number.isFinite(num)) return;
      const clamped = Math.min(max, Math.max(min, Math.round(num)));
      emitPatch({ [key]: clamped });
    };

    return {
      SPICE_META,
      s: normalizedSettings,
      normalizedPacks,
      packAccentClass,
      packBadgeClass,
      togglePack,
      toggleSpice,
      updateNumber,
      emitPatch,
    };
  },
  template: `
    <div class="settings-panel">
      <!-- PACKS -->
      <div>
        <h3 class="settings-section-title">Aktywne paczki kart</h3>
        <div class="pack-selector-grid">
          <button
            v-for="pack in normalizedPacks"
            :key="pack.id"
            type="button"
            class="pack-chip"
            :class="[
              packAccentClass(pack.id),
              { 'is-active': s.enabledPacks.includes(pack.id) }
            ]"
            :disabled="!editable"
            @click="togglePack(pack.id)"
          >
            <div class="stack" style="gap: 2px; min-width: 0;">
              <span class="pack-chip-name">{{ pack.name }}</span>
              <span v-if="pack.description" class="pack-chip-meta">{{ pack.description }}</span>
              <span v-else class="pack-chip-meta mono">{{ pack.id }}</span>
            </div>
            <span class="pack-badge" :class="packBadgeClass(pack.id)">
              {{ s.enabledPacks.includes(pack.id) ? 'ON' : 'OFF' }}
            </span>
          </button>
        </div>
      </div>

      <!-- SPICE LEVELS -->
      <div>
        <h3 class="settings-section-title">Poziom ostrości (filtr kart)</h3>
        <div class="spice-selector">
          <button
            v-for="sp in SPICE_META"
            :key="sp.id"
            type="button"
            class="spice-toggle"
            :class="[sp.cls, { 'is-active': s.allowedSpices.includes(sp.id) }]"
            :disabled="!editable"
            :title="sp.desc"
            @click="toggleSpice(sp.id)"
          >
            <span>{{ s.allowedSpices.includes(sp.id) ? '✓' : '○' }}</span>
            <span>{{ sp.label }}</span>
          </button>
        </div>
      </div>

      <!-- NUMERIC & MODE SETTINGS -->
      <div>
        <h3 class="settings-section-title">Zasady partii</h3>
        <div class="settings-grid">
          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" for="cfg-target-score">Punkty do wygranej</label>
            <select
              id="cfg-target-score"
              class="select"
              :value="s.targetScore"
              :disabled="!editable"
              @change="updateNumber('targetScore', $event.target.value, 1, 50)"
            >
              <option :value="3">3 pkt (szybka)</option>
              <option :value="5">5 pkt</option>
              <option :value="7">7 pkt (klasyk)</option>
              <option :value="10">10 pkt (długa)</option>
              <option :value="12">12 pkt</option>
              <option :value="15">15 pkt (maraton)</option>
              <option v-if="![3,5,7,10,12,15].includes(s.targetScore)" :value="s.targetScore">
                {{ s.targetScore }} pkt
              </option>
            </select>
          </div>

          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" for="cfg-hand-size">Kart na ręce</label>
            <select
              id="cfg-hand-size"
              class="select"
              :value="s.handSize"
              :disabled="!editable"
              @change="updateNumber('handSize', $event.target.value, 3, 15)"
            >
              <option v-for="n in [5, 7, 8, 10, 12, 15]" :key="n" :value="n">{{ n }} kart</option>
              <option v-if="![5,7,8,10,12,15].includes(s.handSize)" :value="s.handSize">
                {{ s.handSize }} kart
              </option>
            </select>
          </div>

          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" for="cfg-timer">Timer rundy</label>
            <select
              id="cfg-timer"
              class="select"
              :value="s.roundTimerSeconds"
              :disabled="!editable"
              @change="updateNumber('roundTimerSeconds', $event.target.value, 0, 600)"
            >
              <option :value="0">Bez limitu</option>
              <option :value="30">30 sek</option>
              <option :value="45">45 sek</option>
              <option :value="60">60 sek</option>
              <option :value="90">90 sek</option>
              <option :value="120">120 sek</option>
              <option v-if="![0,30,45,60,90,120].includes(s.roundTimerSeconds)" :value="s.roundTimerSeconds">
                {{ s.roundTimerSeconds }} sek
              </option>
            </select>
          </div>

          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" for="cfg-blanks">Puste karty na gracza</label>
            <select
              id="cfg-blanks"
              class="select"
              :value="s.blankCardsPerPlayer"
              :disabled="!editable"
              @change="updateNumber('blankCardsPerPlayer', $event.target.value, 0, 5)"
            >
              <option :value="0">0 (wyłączone)</option>
              <option :value="1">1 pusta karta</option>
              <option :value="2">2 puste karty</option>
              <option :value="3">3 puste karty</option>
              <option :value="4">4 puste karty</option>
              <option :value="5">5 pustych kart</option>
            </select>
          </div>

          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" for="cfg-judging">Tryb oceniania</label>
            <select
              id="cfg-judging"
              class="select"
              :value="s.judgingMode"
              :disabled="!editable"
              @change="emitPatch({ judgingMode: $event.target.value })"
            >
              <option value="czar">Car Kart (klasyczny wybór)</option>
              <option value="democratic">Demokracja (głosowanie wszystkich)</option>
            </select>
          </div>

          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label" for="cfg-mulligan">Wymiana ręki (Mulligan)</label>
            <select
              id="cfg-mulligan"
              class="select"
              :value="s.mulliganMode"
              :disabled="!editable"
              @change="emitPatch({ mulliganMode: $event.target.value })"
            >
              <option value="free_once">1× za darmo w grze</option>
              <option value="cost_point">Za 1 punkt (bez limitu)</option>
              <option value="off">Wyłączona</option>
            </select>
          </div>
        </div>
      </div>

      <!-- HOUSE RULE TOGGLES -->
      <div>
        <h3 class="settings-section-title">House Rules</h3>
        <div class="settings-toggles">
          <label class="toggle-row" :class="{ 'is-disabled': !editable }">
            <div class="toggle-row-text">
              <span class="toggle-row-title">Rando Cardrissian (bot)</span>
              <span class="toggle-row-desc">Losowa karta z talii gra jako dodatkowy rywal.</span>
            </div>
            <input
              type="checkbox"
              :checked="s.enableRando"
              :disabled="!editable"
              @change="emitPatch({ enableRando: $event.target.checked })"
            >
          </label>

          <label class="toggle-row" :class="{ 'is-disabled': !editable }">
            <div class="toggle-row-text">
              <span class="toggle-row-title">Karty Pick 2 &amp; Pick 3</span>
              <span class="toggle-row-desc">Czarne karty z wieloma lukami (kombo 2–3 kart).</span>
            </div>
            <input
              type="checkbox"
              :checked="s.enablePick2And3"
              :disabled="!editable"
              @change="emitPatch({ enablePick2And3: $event.target.checked })"
            >
          </label>

          <label class="toggle-row" :class="{ 'is-disabled': !editable }">
            <div class="toggle-row-text">
              <span class="toggle-row-title">Auto-odkrywanie na TV</span>
              <span class="toggle-row-desc">Zagrane karty odsłaniają się automatycznie po zebraniu kompletu.</span>
            </div>
            <input
              type="checkbox"
              :checked="s.autoRevealOnTv"
              :disabled="!editable"
              @change="emitPatch({ autoRevealOnTv: $event.target.checked })"
            >
          </label>
        </div>
      </div>
    </div>
  `,
};
