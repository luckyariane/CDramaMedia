export type SourceMode = 'direct' | 'web_index' | 'pending';

export interface WeiboPhoto {
  id: string;
  thumbUrl: string;
  largeUrl: string;
  width?: number;
  height?: number;
}

export interface WeiboPost {
  postId: string;
  actorId?: string;
  actorName: string;
  weiboUid?: string;
  postUrl: string;
  text: string;
  postedAt: string;
  sourceMode: 'direct' | 'web_index';
  isNew: boolean;
  photos: WeiboPhoto[];
  photoCount: number;
  citationTitle: string;
}

export interface TrackedActor {
  id: string;
  ownerId: string;
  weiboUid: string;
  name: string;
  chineseName: string;
  profileUrl: string;
  avatarUrl: string;
  verifiedReason: string;
  followersText: string;
  category: string;
  sourceMode: SourceMode;
  alertsEnabled: boolean;
  lastCheckedAt: string;
  lastPostId: string;
  lastPostCreatedAt: string;
  newPhotoCount: number;
  knownPostIds: string[];
}

export interface PhotoAlert {
  id: string;
  ownerId: string;
  actorId: string;
  actorName: string;
  weiboUid: string;
  postId: string;
  postUrl: string;
  caption: string;
  photoCount: number;
  previewPhotoUrl: string;
  photoUrls: string[];
  sourceMode: 'direct' | 'web_index';
  read: boolean;
  detectedAt: string;
}

export interface UserSettings {
  ownerId: string;
  displayName: string;
  autoCheckMinutes: 0 | 15 | 30 | 60;
  soundAlerts: boolean;
  browserAlerts: boolean;
}

export interface DiscoveryResult {
  name: string;
  chineseName: string;
  weiboUid: string;
  profileUrl: string;
  category: string;
  description: string;
  recentNote: string;
  verifiedType?: 'blue' | 'yellow' | 'none';
  followersText?: string;
  lastPostedAt?: string;
  lastPostedSortKey?: string;
  sourceUrl?: string;
  sourceTitle?: string;
}

export interface CheckActorResponse {
  profile: {
    weiboUid: string;
    name: string;
    chineseName: string;
    profileUrl: string;
    avatarUrl: string;
    verifiedReason: string;
    followersText: string;
  };
  posts: WeiboPost[];
  sourceMode: 'direct' | 'web_index';
  note: string;
  citations: Array<{ url: string; title?: string }>;
  checkedAt: string;
}
