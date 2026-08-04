import PocketBase from 'pocketbase';
import { create } from 'zustand';

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

type SyncState = {
  status: SyncStatus;
  message: string;
  email: string | null;
  pbUrl: string;
  setPbUrl: (url: string) => void;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<void>;
  signInAnonymous: () => Promise<void>;
  signOut: () => void;
  syncNow: () => Promise<void>;
};

function createClient(url: string) {
  return new PocketBase(url);
}

export const useSyncStore = create<SyncState>((set, get) => ({
  status: 'offline',
  message: 'Local only for now — your notes stay on this device.',
  email: null,
  pbUrl: process.env.EXPO_PUBLIC_POCKETBASE_URL ?? '',

  setPbUrl: (pbUrl) => set({ pbUrl }),

  signIn: async (email, password) => {
    const { pbUrl } = get();
    if (!pbUrl) throw new Error('Set a PocketBase URL in Settings first.');
    const pb = createClient(pbUrl);
    await pb.collection('users').authWithPassword(email, password);
    set({ email, status: 'idle', message: 'Signed in — tap Sync to push/pull' });
  },

  signUp: async (email, password) => {
    const { pbUrl } = get();
    if (!pbUrl) throw new Error('Set a PocketBase URL in Settings first.');
    const pb = createClient(pbUrl);
    await pb.collection('users').create({ email, password, passwordConfirm: password });
    await pb.collection('users').authWithPassword(email, password);
    set({ email, status: 'idle', message: 'Account created' });
  },

  signInAnonymous: async () => {
    const { pbUrl } = get();
    if (!pbUrl) {
      set({
        status: 'offline',
        message: 'Continue without account — data stays on this device',
        email: null,
      });
      return;
    }
    // PocketBase has no built-in anonymous; create ephemeral local-only session marker.
    set({
      email: 'anonymous@local',
      status: 'idle',
      message: 'Continuing without cloud account',
    });
  },

  signOut: () => {
    set({
      email: null,
      status: 'offline',
      message: 'Signed out — local notes remain on device',
    });
  },

  // Fenced off for v1 (see Task 8, church-notes-launch-prep-cursor-tasks-v2.md):
  // the PocketBase last-write-wins upsert below had a known data-loss gap —
  // pulling a note that didn't exist locally yet was silently skipped instead
  // of recreated, meaning a note could quietly never make it to a second
  // device. Disabled rather than risk dropping a user's sermon notes; the
  // push/pull logic stays here, commented out, as the starting point if sync
  // is ever finished properly instead.
  syncNow: async () => {
    set({
      status: 'offline',
      message: 'Local only for now — your notes stay on this device.',
    });

    // const { pbUrl, email } = get();
    // if (!pbUrl || !email || email.endsWith('@local')) {
    //   set({
    //     status: 'offline',
    //     message: 'Offline — changes saved locally, will sync when configured',
    //   });
    //   return;
    // }
    //
    // set({ status: 'syncing', message: 'Syncing…' });
    // try {
    //   const pb = createClient(pbUrl);
    //   if (!pb.authStore.isValid) {
    //     throw new Error('Session expired — sign in again');
    //   }
    //
    //   const db = await getAppDb();
    //   const local = await notesDb.listNotes(db, {});
    //
    //   // Last-write-wins upsert to PocketBase `notes` collection (must exist on server).
    //   for (const item of local) {
    //     const full = await notesDb.getNote(db, item.id);
    //     if (!full) continue;
    //     const payload = {
    //       client_id: full.id,
    //       title: full.title,
    //       content: serializeDocument(full.content),
    //       plain_text: full.plainText,
    //       favorite: full.favorite,
    //       updated_at: full.updatedAt,
    //       deleted_at: full.deletedAt,
    //     };
    //     try {
    //       const existing = await pb.collection('notes').getFirstListItem(`client_id="${full.id}"`);
    //       if ((existing.updated_at as number) < full.updatedAt) {
    //         await pb.collection('notes').update(existing.id, payload);
    //       }
    //     } catch {
    //       await pb.collection('notes').create(payload);
    //     }
    //   }
    //
    //   // Pull remote
    //   const remote = await pb.collection('notes').getFullList({ sort: '-updated_at' });
    //   for (const row of remote) {
    //     const clientId = String(row.client_id);
    //     const localNote = await notesDb.getNote(db, clientId);
    //     const remoteUpdated = Number(row.updated_at) || 0;
    //     if (!localNote) {
    //       // Skip full recreate of content structure for MVP pull of missing only via update path
    //       continue;
    //     }
    //     if (remoteUpdated > localNote.updatedAt) {
    //       await notesDb.updateNote(db, clientId, {
    //         title: String(row.title ?? ''),
    //       });
    //     }
    //   }
    //
    //   set({ status: 'synced', message: 'Synced just now' });
    // } catch (e) {
    //   set({
    //     status: 'error',
    //     message:
    //       e instanceof Error
    //         ? e.message
    //         : 'Sync failed — local data is safe',
    //   });
    // }
  },
}));
