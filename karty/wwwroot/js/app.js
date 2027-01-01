import { createApp, computed, onMounted, onBeforeUnmount } from 'vue';
import {
  store,
  navigate,
  loadSession,
  refreshNetwork,
  disconnectWs,
  removeToast,
  syncRouteFromLocation,
  toggleSoundMute,
} from './store.js';
import { disconnectPartyWs } from './party/partyStore.js';

import LandingView from './components/LandingView.js';
import HostTvView from './components/HostTvView.js';
import PlayerView from './components/PlayerView.js';
import DeckEditorView from './components/DeckEditorView.js';
import PartyHostView from './party/PartyHostView.js';
import PartyPlayerView from './party/PartyPlayerView.js';

const App = {
  components: {
    LandingView,
    HostTvView,
    PlayerView,
    DeckEditorView,
    PartyHostView,
    PartyPlayerView,
  },
  setup() {
    const view = computed(() => store.route.view);
    const code = computed(() => store.route.code);
    const inRoom = computed(() => view.value === 'host' || view.value === 'join');
    const inParty = computed(() => view.value === 'party_host' || view.value === 'party_join');

    const connStatusClass = computed(() => {
      if (store.connected) return 'is-online';
      if (store.reconnecting) return 'is-reconnecting';
      return 'is-offline';
    });

    const connLabel = computed(() => {
      if (store.connected) return 'Połączono';
      if (store.reconnecting) return 'Łączenie…';
      return 'Offline';
    });

    const onPopState = () => {
      const prevView = store.route.view;
      const next = syncRouteFromLocation();
      if ((prevView === 'host' || prevView === 'join') && next.view !== 'host' && next.view !== 'join') {
        disconnectWs();
      }
      if ((prevView === 'party_host' || prevView === 'party_join') && next.view !== prevView) {
        disconnectPartyWs();
      }
    };

    const goHome = () => {
      if (inRoom.value) {
        disconnectWs();
      }
      navigate('/');
    };

    const goDecks = () => {
      if (inRoom.value) {
        disconnectWs();
      }
      navigate('/decks');
    };

    onMounted(() => {
      loadSession();
      refreshNetwork();
      syncRouteFromLocation();
      window.addEventListener('popstate', onPopState);
    });

    onBeforeUnmount(() => {
      window.removeEventListener('popstate', onPopState);
    });

    return {
      store,
      view,
      code,
      inRoom,
      inParty,
      connStatusClass,
      connLabel,
      goHome,
      goDecks,
      toggleSoundMute,
      removeToast,
    };
  },
  template: `
    <div class="app-shell" :class="{ 'is-party': inParty }">
      <header v-if="!inParty" class="topbar">
        <div class="topbar-left">
          <button type="button" class="brand-btn" @click="goHome" title="Powrót na stronę główną">
            <span class="brand-mark" aria-hidden="true">
              <span class="brand-mark-b"></span>
              <span class="brand-mark-w"></span>
            </span>
            <span class="brand-title">
              Karty Dżentelmenów <span class="brand-pl">PL</span>
            </span>
          </button>

          <span v-if="inRoom && code" class="topbar-room-code" :title="'Kod pokoju: ' + code">
            {{ code }}
          </span>
        </div>

        <div class="topbar-right">
          <span
            v-if="inRoom || store.reconnecting"
            class="conn-pill"
            :class="connStatusClass"
            role="status"
            aria-live="polite"
          >
            <span class="conn-dot" aria-hidden="true"></span>
            <span class="conn-label">{{ connLabel }}</span>
          </span>

          <button
            v-if="view !== 'decks'"
            type="button"
            class="btn btn-ghost btn-sm"
            @click="goDecks"
            title="Edytor kart i import PYX"
          >
            <span aria-hidden="true">🃏</span>
            <span class="conn-label">Talie</span>
          </button>

          <button
            type="button"
            class="btn btn-ghost btn-icon"
            @click="toggleSoundMute"
            :title="store.soundMuted ? 'Włącz dźwięki' : 'Wycisz dźwięki'"
            :aria-label="store.soundMuted ? 'Włącz dźwięki' : 'Wycisz dźwięki'"
          >
            {{ store.soundMuted ? '🔇' : '🔊' }}
          </button>

          <button
            v-if="view !== 'landing'"
            type="button"
            class="btn btn-secondary btn-sm"
            @click="goHome"
            title="Strona główna"
          >
            Start
          </button>
        </div>
      </header>

      <main class="app-main">
        <landing-view v-if="view === 'landing'" />
        <host-tv-view v-else-if="view === 'host'" :key="'host-' + code" :code="code" />
        <player-view v-else-if="view === 'join'" :key="'join-' + code" :code="code" />
        <deck-editor-view v-else-if="view === 'decks'" />
        <party-host-view v-else-if="view === 'party_host'" :key="'phost-' + code" :code="code" />
        <party-player-view v-else-if="view === 'party_join'" :key="'pjoin-' + code" :code="code" />
      </main>

      <div v-if="store.toasts.length" class="toast-container" aria-live="polite">
        <div
          v-for="toast in store.toasts"
          :key="toast.id"
          class="toast"
          :class="'toast-' + (toast.level || 'info')"
          role="alert"
        >
          <span>{{ toast.message }}</span>
          <button
            type="button"
            class="toast-close"
            @click="removeToast(toast.id)"
            aria-label="Zamknij powiadomienie"
          >×</button>
        </div>
      </div>
    </div>
  `,
};

createApp(App).mount('#app');
