import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { PhotoAlert, TrackedActor, UserSettings, WeiboPost } from '../types';
import { clampStr, toSafeFirestoreId } from './weiboUtils';

export async function ensureUserProfile(uid: string, displayName: string): Promise<UserSettings> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      return {
        ownerId: uid,
        displayName: clampStr(data.displayName, 100),
        autoCheckMinutes:
          data.autoCheckMinutes === 15 || data.autoCheckMinutes === 30 || data.autoCheckMinutes === 60
            ? data.autoCheckMinutes
            : 0,
        soundAlerts: Boolean(data.soundAlerts),
        browserAlerts: Boolean(data.browserAlerts),
      };
    }

    const initial: UserSettings = {
      ownerId: uid,
      displayName: clampStr(displayName || 'Viewer', 100),
      autoCheckMinutes: 0,
      soundAlerts: true,
      browserAlerts: false,
    };

    await setDoc(ref, {
      ...initial,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return initial;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateUserSettings(
  uid: string,
  patch: Partial<Pick<UserSettings, 'displayName' | 'autoCheckMinutes' | 'soundAlerts' | 'browserAlerts'>>
): Promise<void> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    const sanitized: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.displayName !== undefined) sanitized.displayName = clampStr(patch.displayName, 100);
    if (patch.autoCheckMinutes !== undefined) sanitized.autoCheckMinutes = patch.autoCheckMinutes;
    if (patch.soundAlerts !== undefined) sanitized.soundAlerts = Boolean(patch.soundAlerts);
    if (patch.browserAlerts !== undefined) sanitized.browserAlerts = Boolean(patch.browserAlerts);
    await updateDoc(ref, sanitized);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function loadActors(uid: string): Promise<TrackedActor[]> {
  const path = `users/${uid}/actors`;
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        weiboUid: String(data.weiboUid || d.id),
        name: String(data.name || ''),
        chineseName: String(data.chineseName || ''),
        profileUrl: String(data.profileUrl || ''),
        avatarUrl: String(data.avatarUrl || ''),
        verifiedReason: String(data.verifiedReason || ''),
        followersText: String(data.followersText || ''),
        category: String(data.category || 'C-Drama'),
        sourceMode:
          data.sourceMode === 'direct' || data.sourceMode === 'web_index' ? data.sourceMode : 'pending',
        alertsEnabled: Boolean(data.alertsEnabled),
        lastCheckedAt: String(data.lastCheckedAt || ''),
        lastPostId: String(data.lastPostId || ''),
        lastPostCreatedAt: String(data.lastPostCreatedAt || ''),
        newPhotoCount: Number(data.newPhotoCount || 0),
        knownPostIds: Array.isArray(data.knownPostIds) ? data.knownPostIds.slice(0, 40).map(String) : [],
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveActorDoc(uid: string, actor: TrackedActor, isNew: boolean): Promise<void> {
  const actorId = toSafeFirestoreId(actor.id, 'actor');
  const path = `users/${uid}/actors/${actorId}`;
  const ref = doc(db, 'users', uid, 'actors', actorId);
  try {
    const payload = {
      ownerId: uid,
      weiboUid: toSafeFirestoreId(actor.weiboUid, 'actor').slice(0, 64),
      name: clampStr(actor.name || 'Actor', 120),
      chineseName: clampStr(actor.chineseName, 120),
      profileUrl: clampStr(actor.profileUrl || 'https://weibo.com', 400),
      avatarUrl: clampStr(actor.avatarUrl, 600),
      verifiedReason: clampStr(actor.verifiedReason, 240),
      followersText: clampStr(actor.followersText, 60),
      category: clampStr(actor.category || 'C-Drama', 60),
      sourceMode: actor.sourceMode,
      alertsEnabled: Boolean(actor.alertsEnabled),
      lastCheckedAt: clampStr(actor.lastCheckedAt, 64),
      lastPostId: clampStr(actor.lastPostId, 120),
      lastPostCreatedAt: clampStr(actor.lastPostCreatedAt, 80),
      newPhotoCount: Math.max(0, Math.min(1000, Math.floor(actor.newPhotoCount || 0))),
      knownPostIds: actor.knownPostIds.slice(0, 40).map((s) => clampStr(s, 120)),
      updatedAt: serverTimestamp(),
    };

    if (isNew) {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        name: payload.name,
        chineseName: payload.chineseName,
        profileUrl: payload.profileUrl,
        avatarUrl: payload.avatarUrl,
        verifiedReason: payload.verifiedReason,
        followersText: payload.followersText,
        category: payload.category,
        sourceMode: payload.sourceMode,
        lastCheckedAt: payload.lastCheckedAt,
        lastPostId: payload.lastPostId,
        lastPostCreatedAt: payload.lastPostCreatedAt,
        newPhotoCount: payload.newPhotoCount,
        knownPostIds: payload.knownPostIds,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function toggleActorAlertDoc(uid: string, actorId: string, enabled: boolean): Promise<void> {
  const safeId = toSafeFirestoreId(actorId);
  const path = `users/${uid}/actors/${safeId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'actors', safeId), {
      alertsEnabled: enabled,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function renameActorDoc(uid: string, actorId: string, newName: string): Promise<void> {
  const safeId = toSafeFirestoreId(actorId);
  const path = `users/${uid}/actors/${safeId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'actors', safeId), {
      name: clampStr(newName.trim() || 'Actor', 120),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function clearActorNewCount(uid: string, actorId: string): Promise<void> {
  const safeId = toSafeFirestoreId(actorId);
  const path = `users/${uid}/actors/${safeId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'actors', safeId), {
      newPhotoCount: 0,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteActorDoc(uid: string, actorId: string): Promise<void> {
  const safeId = toSafeFirestoreId(actorId);
  const postsPath = `users/${uid}/actors/${safeId}/posts`;
  const actorPath = `users/${uid}/actors/${safeId}`;
  try {
    const postsQuery = query(collection(db, postsPath), where('ownerId', '==', uid), limit(40));
    const postsSnap = await getDocs(postsQuery);
    const batch = writeBatch(db);
    postsSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'users', uid, 'actors', safeId));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, actorPath);
  }
}

export async function loadPostsForActor(uid: string, actorId: string): Promise<WeiboPost[]> {
  const safeActorId = toSafeFirestoreId(actorId);
  const path = `users/${uid}/actors/${safeActorId}/posts`;
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(20));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      const rawPhotos = Array.isArray(data.photos) ? data.photos : [];
      return {
        postId: String(data.postId || d.id),
        actorId: safeActorId,
        actorName: String(data.actorName || ''),
        postUrl: String(data.postUrl || ''),
        text: String(data.text || ''),
        postedAt: String(data.postedAt || ''),
        sourceMode: data.sourceMode === 'direct' ? 'direct' : 'web_index',
        isNew: Boolean(data.isNew),
        photos: rawPhotos.slice(0, 18).map((p: Record<string, unknown>, idx: number) => ({
          id: String(p.id || `${d.id}_${idx}`),
          thumbUrl: String(p.thumbUrl || ''),
          largeUrl: String(p.largeUrl || ''),
          width: typeof p.width === 'number' ? p.width : undefined,
          height: typeof p.height === 'number' ? p.height : undefined,
        })),
        photoCount: Number(data.photoCount || 0),
        citationTitle: String(data.citationTitle || ''),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveActorPosts(
  uid: string,
  actorId: string,
  posts: WeiboPost[],
  isInitialAdd = false
): Promise<void> {
  const safeActorId = toSafeFirestoreId(actorId);
  const limited = posts.slice(0, 10);
  await Promise.all(
    limited.map(async (post) => {
      const safePostId = toSafeFirestoreId(post.postId, 'post');
      const path = `users/${uid}/actors/${safeActorId}/posts/${safePostId}`;
      const ref = doc(db, 'users', uid, 'actors', safeActorId, 'posts', safePostId);
      try {
        const photos = post.photos.slice(0, 18).map((p) => {
          const entry: Record<string, unknown> = {
            id: clampStr(p.id, 100),
            thumbUrl: clampStr(p.thumbUrl, 600),
            largeUrl: clampStr(p.largeUrl, 600),
          };
          if (typeof p.width === 'number' && Number.isFinite(p.width)) entry.width = p.width;
          if (typeof p.height === 'number' && Number.isFinite(p.height)) entry.height = p.height;
          return entry;
        });

        const payload = {
          actorName: clampStr(post.actorName || 'Actor', 120),
          postUrl: clampStr(post.postUrl, 500),
          text: clampStr(post.text, 1000),
          postedAt: clampStr(post.postedAt, 80),
          sourceMode: post.sourceMode,
          isNew: Boolean(post.isNew),
          photos,
          photoCount: Math.max(0, Math.min(18, Math.floor(post.photoCount || photos.length))),
          citationTitle: clampStr(post.citationTitle, 200),
          updatedAt: serverTimestamp(),
        };

        if (!isInitialAdd) {
          const existingSnap = await getDoc(ref);
          if (existingSnap.exists()) {
            await updateDoc(ref, payload);
            return;
          }
        }

        await setDoc(ref, {
          ...payload,
          ownerId: uid,
          actorId: safeActorId,
          postId: clampStr(post.postId, 120),
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    })
  );
}

export async function loadAlerts(uid: string): Promise<PhotoAlert[]> {
  const path = `users/${uid}/alerts`;
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId || uid),
          actorId: String(data.actorId || ''),
          actorName: String(data.actorName || ''),
          weiboUid: String(data.weiboUid || ''),
          postId: String(data.postId || ''),
          postUrl: String(data.postUrl || ''),
          caption: String(data.caption || ''),
          photoCount: Number(data.photoCount || 0),
          previewPhotoUrl: String(data.previewPhotoUrl || ''),
          photoUrls: Array.isArray(data.photoUrls) ? data.photoUrls.slice(0, 18).map(String) : [],
          sourceMode: data.sourceMode === 'direct' ? 'direct' : 'web_index',
          read: Boolean(data.read),
          detectedAt: String(data.detectedAt || ''),
        } as PhotoAlert;
      })
      .sort((a, b) => b.detectedAt.localeCompare(a.detectedAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveAlertDoc(uid: string, alert: PhotoAlert): Promise<void> {
  const safeId = toSafeFirestoreId(alert.id, 'alert');
  const path = `users/${uid}/alerts/${safeId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'alerts', safeId), {
      ownerId: uid,
      actorId: toSafeFirestoreId(alert.actorId, 'actor'),
      actorName: clampStr(alert.actorName || 'Actor', 120),
      weiboUid: toSafeFirestoreId(alert.weiboUid, 'actor').slice(0, 64),
      postId: clampStr(alert.postId, 120),
      postUrl: clampStr(alert.postUrl, 500),
      caption: clampStr(alert.caption, 400),
      photoCount: Math.max(0, Math.min(18, Math.floor(alert.photoCount || 0))),
      previewPhotoUrl: clampStr(alert.previewPhotoUrl, 600),
      photoUrls: alert.photoUrls.slice(0, 18).map((u) => clampStr(u, 600)),
      sourceMode: alert.sourceMode,
      read: Boolean(alert.read),
      detectedAt: clampStr(alert.detectedAt, 64),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function markAlertReadDoc(uid: string, alertId: string, read: boolean): Promise<void> {
  const safeId = toSafeFirestoreId(alertId);
  const path = `users/${uid}/alerts/${safeId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'alerts', safeId), { read });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteAlertDoc(uid: string, alertId: string): Promise<void> {
  const safeId = toSafeFirestoreId(alertId);
  const path = `users/${uid}/alerts/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'alerts', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
