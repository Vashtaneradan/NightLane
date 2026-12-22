<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { MAX_NAME_LENGTH } from '@nightlane/shared';
import { savedName } from '../net/session.ts';
import NightLaneLogo from './NightLaneLogo.vue';

const props = defineProps<{ initialCode: string }>();
const emit = defineEmits<{ enter: [code: string, name: string] }>();

const name = ref(savedName());
const code = ref(normalizeCode(props.initialCode));
const busy = ref(false);
const error = ref('');

async function create(): Promise<void> {
  busy.value = true;
  error.value = '';
  try {
    const res = await fetch('/api/rooms', { method: 'POST' });
    if (!res.ok) throw new Error(await res.text());
    const data = (await res.json()) as { code: string };
    emit('enter', data.code, name.value.trim());
  } catch {
    error.value = 'Der Server ist nicht erreichbar.';
  } finally {
    busy.value = false;
  }
}

/**
 * Room codes have no case: the field shows each letter in upper case at once.
 * Not v-model, because v-model on Android waits for the end of a word from the
 * keyboard, and the keyboard can change a word or add a space.
 */
function onCode(e: Event): void {
  const input = e.target as HTMLInputElement;
  const clean = normalizeCode(input.value);
  code.value = clean;
  if (input.value !== clean) input.value = clean;
}

function normalizeCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4);
}

// A link with a room code (QR code, "Einladen") goes straight into the lobby. The name can change there.
onMounted(() => {
  if (code.value.length === 4) void join();
});

async function join(): Promise<void> {
  const c = normalizeCode(code.value);
  if (c.length !== 4) {
    error.value = 'Der Raumcode hat 4 Zeichen.';
    return;
  }
  busy.value = true;
  error.value = '';
  try {
    const res = await fetch(`/api/rooms/${c}`);
    if (res.status === 404) {
      error.value = `Raum ${c} gibt es nicht.`;
      return;
    }
    if (!res.ok) throw new Error(await res.text());
    emit('enter', c, name.value.trim());
  } catch {
    error.value = 'Der Server ist nicht erreichbar.';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <main class="start">
    <h1><NightLaneLogo animated /></h1>
    <div class="fields">
      <label>
        Dein Name
        <input v-model="name" :maxlength="MAX_NAME_LENGTH" autocomplete="nickname" placeholder="Name" />
      </label>

      <form class="join" @submit.prevent="join">
        <input
          :value="code"
          class="code"
          maxlength="4"
          autocapitalize="characters"
          autocomplete="off"
          autocorrect="off"
          spellcheck="false"
          placeholder="CODE"
          @input="onCode"
        />
        <button :disabled="busy" type="submit">Beitreten</button>
      </form>

      <div class="or">oder</div>
      <button class="primary" :disabled="busy" @click="create">Neuen Raum erstellen</button>

      <p v-if="error" class="err">{{ error }}</p>
    </div>
  </main>
</template>

<style scoped>
.start {
  height: 100%;
  overflow: auto;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-content: center;
  gap: 14px;
  max-width: 360px;
  margin: 0 auto;
  padding: 24px;
  -webkit-user-select: text;
  user-select: text;
}
/* The logo uses the whole width of the column, the gliders fly in from outside. On a low screen it is smaller, so the page fits. */
h1 {
  justify-self: center;
  width: min(100% + 48px, max(140px, (100dvh - 310px) * 1.62));
  margin: 0 -24px 4px;
}
/* On a very low screen the page starts at the top, so you can scroll to all of it. With @supports, because the build removes a second align-content in the same rule. */
@supports (align-content: safe center) {
  .start {
    align-content: safe center;
  }
}
.fields {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
}
label {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 6px;
  color: var(--muted);
  font-size: 14px;
}
input {
  font: inherit;
  font-size: 18px;
  color: var(--text);
  background: #0c1220;
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 10px 12px;
}
.join {
  display: flex;
  gap: 8px;
}
.code {
  width: 7.5em;
  text-transform: uppercase;
  letter-spacing: 0.3em;
  font-weight: 700;
}
button {
  font: inherit;
  font-size: 17px;
  color: var(--text);
  background: #16203a;
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 10px 14px;
  flex: 1;
}
button.primary {
  background: #1b4a6b;
  border-color: #56b4e9;
}
button:disabled {
  opacity: 0.5;
}
.or {
  text-align: center;
  color: var(--muted);
  font-size: 13px;
}
.err {
  color: #ff6b3d;
  margin: 0;
}

/* Phone across: the logo on the left, the fields on the right. Full width, so the gliders fly in from the edge of the screen. */
@media (orientation: landscape) and (min-width: 540px) and (max-height: 560px) {
  .start {
    --side: max(20px, (100% - 780px) / 2);
    grid-template-columns: minmax(0, 1.25fr) minmax(250px, 1fr);
    align-items: center;
    column-gap: clamp(16px, 5vw, 56px);
    max-width: none;
    padding: 10px max(var(--side), env(safe-area-inset-right)) 10px max(var(--side), env(safe-area-inset-left));
  }
  /* The whole logo fits in the height. */
  h1 {
    width: min(100%, (100dvh - 20px) * 1.62);
    margin: 0;
  }
  .fields {
    gap: 10px;
  }
}
</style>
