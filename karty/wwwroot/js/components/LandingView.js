import { ref, computed, onMounted } from 'vue';
import {
  store,
  navigate,
  saveSession,
  clearSession,
  addToast,
  refreshNetwork,
} from '../store.js';

export default {
  name: 'LandingView',
  setup() {
    const hostName = ref(store.session?.playerName || 'Host');
    const hostPlays = ref(false);
    const joinCode = ref('');
    const joinName = ref(store.session?.playerName || '');

    const creating = ref(false);
    const creatingParty = ref(false);
    const joining = ref(false);
    const joiningParty = ref(false);
    const partyJoinCode = ref('');
    const deckStats = ref(null);
    const joinPreview = ref(null);

    const hasResumeSession = computed(() => Boolean(store.session && store.session.roomCode));

    const preferredJoinUrl = computed(() => {
      if (store.network && store.network.joinBaseUrl) {
        return store.network.joinBaseUrl;
      }
      if (typeof window !== 'undefined') {
        return window.location.origin;
      }
      return '';
    });

    const totalCards = computed(() => {
      if (!deckStats.value) return 0;
      return (deckStats.value.blackCount || 0) + (deckStats.value.whiteCount || 0);
    });

    const spiceTotals = computed(() => {
      const sc = deckStats.value && deckStats.value.spiceCounts;
      if (!sc) return { neutral: 0, funny: 0, unhinged: 0 };
      const b = sc.black || {};
      const w = sc.white || {};
      return {
        neutral: (b.neutral || 0) + (w.neutral || 0),
        funny: (b.funny || 0) + (w.funny || 0),
        unhinged: (b.unhinged || 0) + (w.unhinged || 0),
      };
    });

    const loadDeckStats = async () => {
      try {
        const res = await fetch('/api/decks', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        deckStats.value = data;
      } catch {
        // silent fail on landing badge
      }
    };

    const normalizeCodeInput = () => {
      joinCode.value = String(joinCode.value || '')
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 4);
      joinPreview.value = null;
    };

    const createRoom = async () => {
      if (creating.value) return;
      const trimmedName = (hostName.value || '').trim() || 'Host';
      if (hostPlays.value && trimmedName.length < 1) {
        addToast('Podaj swój nick, aby dołączyć jako gracz.', 'warning');
        return;
      }
      creating.value = true;
      try {
        const res = await fetch('/api/rooms', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            hostName: trimmedName,
            hostPlays: Boolean(hostPlays.value),
            settings: {},
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.roomCode) {
          addToast(data.error || data.message || 'Nie udało się utworzyć pokoju.', 'error');
          return;
        }
        saveSession({
          roomCode: data.roomCode,
          token: data.hostToken || data.playerToken || '',
          role: 'host',
          playerName: trimmedName,
        });
        addToast(`Pokój ${data.roomCode} gotowy! Zaproś ekipę kodem QR.`, 'success');
        navigate(`/host/${data.roomCode}`);
      } catch {
        addToast('Błąd połączenia z lokalnym serwerem.', 'error');
      } finally {
        creating.value = false;
      }
    };

    const joinRoom = async () => {
      if (joining.value) return;
      normalizeCodeInput();
      const code = joinCode.value;
      const nick = (joinName.value || '').trim();
      if (code.length < 4) {
        addToast('Wpisz 4-znakowy kod pokoju z ekranu TV.', 'warning');
        return;
      }
      if (!nick) {
        addToast('Wpisz swój nick, żeby wejść do gry.', 'warning');
        return;
      }
      joining.value = true;
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(code)}`, { cache: 'no-store' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.exists === false) {
          addToast(`Pokój ${code} nie istnieje lub wygasł.`, 'error');
          return;
        }
        joinPreview.value = data;
        const generateClientToken = () => {
          if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
            const bytes = new Uint8Array(16);
            crypto.getRandomValues(bytes);
            return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
          }
          return `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 18)}`;
        };

        const reuseToken =
          store.session &&
          store.session.roomCode === code &&
          store.session.playerName === nick &&
          store.session.role === 'player' &&
          store.session.token
            ? store.session.token
            : generateClientToken();

        saveSession({
          roomCode: code,
          token: reuseToken,
          role: 'player',
          playerName: nick,
        });
        navigate(`/join/${code}`);
      } catch {
        addToast('Nie udało się sprawdzić pokoju. Sprawdź sieć Wi-Fi.', 'error');
      } finally {
        joining.value = false;
      }
    };

    const resumeSession = () => {
      if (!store.session || !store.session.roomCode) return;
      const target =
        store.session.role === 'host'
          ? `/host/${store.session.roomCode}`
          : `/join/${store.session.roomCode}`;
      navigate(target);
    };

    const dismissSession = () => {
      clearSession();
    };

    const openDeckEditor = () => {
      navigate('/decks');
    };

    const normalizePartyCodeInput = () => {
      partyJoinCode.value = String(partyJoinCode.value || '')
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 4);
    };

    const createPartyRoom = async () => {
      if (creatingParty.value) return;
      creatingParty.value = true;
      try {
        const res = await fetch('/api/party/rooms', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ hostName: 'TV' }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.roomCode || !data.hostToken) {
          addToast(data.error || 'Nie udało się utworzyć pokoju Party.', 'error');
          return;
        }
        try {
          window.localStorage.setItem(
            'patopack_session_v1',
            JSON.stringify({
              roomCode: String(data.roomCode).toUpperCase(),
              token: data.hostToken,
              role: 'host',
              playerName: 'TV',
              avatar: '📺',
              color: '#facc15',
            }),
          );
        } catch {
          // ignore storage errors
        }
        addToast(`PATOPACK ${data.roomCode} gotowy! Zeskanuj QR telefonami.`, 'success');
        navigate(`/party/host/${data.roomCode}`);
      } catch {
        addToast('Błąd połączenia z lokalnym serwerem.', 'error');
      } finally {
        creatingParty.value = false;
      }
    };

    const goPartyJoin = async () => {
      if (joiningParty.value) return;
      normalizePartyCodeInput();
      const code = partyJoinCode.value;
      if (code.length < 4) {
        addToast('Wpisz 4-znakowy kod pokoju z ekranu TV.', 'warning');
        return;
      }
      joiningParty.value = true;
      try {
        const res = await fetch(`/api/party/rooms/${encodeURIComponent(code)}`, { cache: 'no-store' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.exists === false) {
          addToast(`Pokój Party ${code} nie istnieje lub wygasł.`, 'error');
          return;
        }
        navigate(`/party/join/${code}`);
      } catch {
        addToast('Nie udało się sprawdzić pokoju. Sprawdź sieć Wi-Fi.', 'error');
      } finally {
        joiningParty.value = false;
      }
    };

    onMounted(() => {
      // Prefill code if linked with ?code=XXXX
      try {
        const params = new URLSearchParams(window.location.search);
        const queryCode = params.get('code');
        if (queryCode) {
          joinCode.value = queryCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
        }
      } catch {
        // ignore URL parse issues
      }
      if (!store.network) {
        refreshNetwork();
      }
      loadDeckStats();
    });

    return {
      store,
      hostName,
      hostPlays,
      joinCode,
      joinName,
      creating,
      creatingParty,
      joining,
      joiningParty,
      partyJoinCode,
      deckStats,
      joinPreview,
      hasResumeSession,
      preferredJoinUrl,
      totalCards,
      spiceTotals,
      normalizeCodeInput,
      normalizePartyCodeInput,
      createRoom,
      createPartyRoom,
      joinRoom,
      goPartyJoin,
      resumeSession,
      dismissSession,
      openDeckEditor,
    };
  },
  template: `
    <div class="landing-shell fade-up">
      <div v-if="hasResumeSession" class="resume-banner">
        <div class="row-wrap">
          <span class="badge badge-jp2">Aktywna sesja</span>
          <span>
            Wróć do pokoju <strong class="mono text-gold">{{ store.session.roomCode }}</strong>
            jako <strong>{{ store.session.role === 'host' ? 'Host / TV' : (store.session.playerName || 'Gracz') }}</strong>
          </span>
        </div>
        <div class="row-wrap">
          <button type="button" class="btn btn-gold btn-sm" @click="resumeSession">
            Wróć do gry
          </button>
          <button type="button" class="btn btn-ghost btn-sm" @click="dismissSession">
            Zapomnij
          </button>
        </div>
      </div>

      <section class="patopack-hero">
        <div class="patopack-hero-grid">
          <div>
            <div class="landing-eyebrow">
              <span class="badge badge-jp2">SYLWESTER 2027 · LAN + QR</span>
              <span class="badge badge-unhinged">18+ · ZERO NUDY</span>
              <span class="badge badge-neutral">PC = TV · Telefony grają</span>
            </div>

            <h1 class="patopack-title">
              <span class="patopack-title-grad">PATOPACK 2027</span><br>
              6 gier na 3–4 osoby
            </h1>
            <p class="landing-subtitle" style="margin-bottom: 0;">
              Jeden kod QR na całą noc. Hostujesz na kompie/TV (PC nie gra), a ekipa wbija z telefonów.
              Ostry, absurdalny humor dla dorosłych — bez seksu i bez dziecinnych gierek.
            </p>

            <div class="patopack-chips">
              <span class="patopack-chip">🤥 Ściema Totalna</span>
              <span class="patopack-chip">🔥 Trybunał Chamstwa</span>
              <span class="patopack-chip">🎨 Bazgroły po Promilach</span>
              <span class="patopack-chip">🎯 Skala Pojebania</span>
              <span class="patopack-chip">🐀 Szczur w Pokoju</span>
              <span class="patopack-chip">🐍 Krzywa Jazda 60 FPS</span>
            </div>
          </div>

          <div class="patopack-cta-card">
            <button
              type="button"
              class="btn btn-neon btn-lg btn-block"
              style="min-height: 58px; font-size: 1.08rem;"
              :disabled="creatingParty"
              @click="createPartyRoom"
            >
              {{ creatingParty ? 'Odpalam pokój TV…' : '📺 Odpal Ekran TV (6 Gier + QR)' }}
            </button>
            <div class="form-hint text-center">
              PC pokazuje ekran główny, kod QR i odpala dźwięki. Wszyscy gracze grają wyłącznie na telefonach.
            </div>

            <div style="border-top: 1px solid rgba(255,255,255,0.12); padding-top: 12px;">
              <form class="stack" style="gap: 8px;" @submit.prevent="goPartyJoin">
                <label class="form-label" for="party-join-code" style="margin: 0;">Masz już kod pokoju Party na TV?</label>
                <div style="display: flex; gap: 8px;">
                  <input
                    id="party-join-code"
                    v-model="partyJoinCode"
                    @input="normalizePartyCodeInput"
                    class="input input-code"
                    style="flex: 1; text-align: center;"
                    type="text"
                    maxlength="4"
                    placeholder="ABCD"
                    autocomplete="off"
                    autocapitalize="characters"
                    spellcheck="false"
                  >
                  <button type="submit" class="btn btn-cyan" :disabled="joiningParty">
                    {{ joiningParty ? '…' : 'Wbijaj' }}
                  </button>
                </div>
              </form>
            </div>
            <div v-if="preferredJoinUrl" class="form-hint text-center">
              LAN Wi-Fi: <strong class="mono">{{ preferredJoinUrl }}</strong>
            </div>
          </div>
        </div>
      </section>

      <section class="landing-hero">
        <div>
          <div class="landing-eyebrow">
            <span class="badge badge-jp2">KLASYK OFFLINE LAN</span>
            <span class="badge badge-muted">Karty Przeciwko Ludzkości</span>
            <span v-if="deckStats" class="badge badge-neutral">
              {{ totalCards }} kart w talii
            </span>
          </div>

          <h2 class="landing-title" style="font-size: clamp(1.8rem, 3.2vw, 2.5rem);">
            Karty <span class="landing-title-accent">Dżentelmenów</span> PL
          </h2>
          <p class="landing-subtitle">
            Osobny tryb karciany z Car Kart, Rando Cardrissian i własnymi kartami. PC domyślnie tylko wyświetla ekran TV.
          </p>

          <div class="landing-stats" v-if="deckStats">
            <span class="badge badge-muted">
              ⬛ {{ deckStats.blackCount }} czarnych
            </span>
            <span class="badge badge-muted">
              ⬜ {{ deckStats.whiteCount }} białych
            </span>
            <span class="badge badge-muted">
              📦 {{ (deckStats.packs || []).length }} paczek
            </span>
            <span class="badge badge-neutral" v-if="spiceTotals.neutral">
              Grzeczne: {{ spiceTotals.neutral }}
            </span>
            <span class="badge badge-funny" v-if="spiceTotals.funny">
              Śmieszne: {{ spiceTotals.funny }}
            </span>
            <span class="badge badge-unhinged" v-if="spiceTotals.unhinged">
              Hardcore: {{ spiceTotals.unhinged }}
            </span>
          </div>
          <div v-else class="landing-stats">
            <span class="badge badge-muted">Ładowanie statystyk talii…</span>
          </div>
        </div>

        <div class="mini-card-fan" aria-hidden="true">
          <div class="mini-fan-card mini-fan-black">
            <span>Co naprawdę uratuje dzisiejszą domówkę przed całkowitą ciszą?</span>
            <span class="black-card-brand">Karty Dżentelmenów PL</span>
          </div>
          <div class="mini-fan-card mini-fan-white">
            <span>Kremówka o 21:37 podana z kamienną twarzą.</span>
            <span class="white-card-brand">Edycja LAN</span>
          </div>
        </div>
      </section>

      <section class="landing-grid">
        <!-- HOST / TV -->
        <article class="landing-card landing-card-host">
          <div class="landing-card-head">
            <div>
              <h2>Hostuj grę (TV / Host)</h2>
              <p>Uruchom ekran główny z kodem QR, tablicą wyników i panelem zasad pokoju.</p>
            </div>
            <span class="badge badge-jp2">📺 HOST</span>
          </div>

          <form class="stack" @submit.prevent="createRoom">
            <div class="form-group" style="margin-bottom: 4px;">
              <label class="form-label" for="host-name-input">Nazwa hosta</label>
              <input
                id="host-name-input"
                v-model="hostName"
                class="input"
                type="text"
                maxlength="24"
                placeholder="np. Gospodarz"
                autocomplete="nickname"
              >
            </div>

            <label class="toggle-row">
              <div class="toggle-row-text">
                <span class="toggle-row-title">Chcę też grać z tego urządzenia</span>
                <span class="toggle-row-desc">
                  Wyłącz, jeśli to tylko wspólny telewizor. Gdy włączone, otworzysz swoją rękę w panelu bocznym.
                </span>
              </div>
              <input v-model="hostPlays" type="checkbox">
            </label>

            <div class="landing-card-actions">
              <button
                type="submit"
                class="btn btn-gold btn-lg btn-block"
                :disabled="creating"
              >
                {{ creating ? 'Tworzenie pokoju…' : 'Załóż nowy pokój' }}
              </button>
              <span v-if="preferredJoinUrl" class="form-hint text-center">
                Adres w sieci LAN: <strong class="mono">{{ preferredJoinUrl }}</strong>
              </span>
            </div>
          </form>
        </article>

        <!-- JOIN -->
        <article class="landing-card landing-card-join">
          <div class="landing-card-head">
            <div>
              <h2>Dołącz do pokoju</h2>
              <p>Wpisz 4-znakowy kod z ekranu TV i swój nick, aby dobrać karty na telefon.</p>
            </div>
            <span class="badge badge-neutral">📱 GRACZ</span>
          </div>

          <form class="stack" @submit.prevent="joinRoom">
            <div class="form-group" style="margin-bottom: 4px;">
              <label class="form-label" for="join-code-input">Kod pokoju</label>
              <input
                id="join-code-input"
                v-model="joinCode"
                @input="normalizeCodeInput"
                class="input input-code"
                type="text"
                inputmode="text"
                maxlength="4"
                placeholder="ABCD"
                autocomplete="off"
                autocapitalize="characters"
                spellcheck="false"
              >
            </div>

            <div class="form-group" style="margin-bottom: 4px;">
              <label class="form-label" for="join-name-input">Twój nick</label>
              <input
                id="join-name-input"
                v-model="joinName"
                class="input"
                type="text"
                maxlength="24"
                placeholder="np. Janusz, Kasia, Zbyszek"
                autocomplete="nickname"
              >
            </div>

            <div class="landing-card-actions">
              <button
                type="submit"
                class="btn btn-primary btn-lg btn-block"
                :disabled="joining"
              >
                {{ joining ? 'Sprawdzanie pokoju…' : 'Wejdź do pokoju' }}
              </button>
              <span class="form-hint text-center">
                Możesz też po prostu zeskanować kod QR aparatem w telefonie.
              </span>
            </div>
          </form>
        </article>
      </section>

      <section class="landing-footer-bar">
        <div class="stack" style="gap: 4px;">
          <strong>Chcesz dorzucić własne żarty albo paczkę z JSON Against Humanity?</strong>
          <span class="form-hint">
            Przeglądaj wszystkie karty, dodawaj lokalne hity, filtruj ostrość i importuj/eksportuj paczki PYX.
          </span>
        </div>
        <button type="button" class="btn btn-secondary" @click="openDeckEditor">
          Edytor kart &amp; Import PYX →
        </button>
      </section>
    </div>
  `,
};
