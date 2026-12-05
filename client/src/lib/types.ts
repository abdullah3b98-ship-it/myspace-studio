export type Category = 'image' | 'video' | 'audio' | 'gif' | 'pdf' | 'archive' | 'document' | 'project' | 'other';

export interface User {
  id: string; email: string; username: string; display_name: string; bio: string; avatar_url: string | null;
  storage_quota_bytes: number; theme: 'dark' | 'light'; language: 'ar' | 'en'; default_file_visibility: 'private' | 'public';
  is_public_profile: boolean; created_at: string; updated_at: string;
}
export interface StorageInfo { used: number; quota: number; remaining: number }

export interface FileItem {
  id: string; user_id: string; folder_id: string | null; name: string; original_name: string; mime_type: string; category: Category;
  size_bytes: number; has_thumb: boolean; sha256_hash: string | null; width: number | null; height: number | null;
  duration_seconds: number | null; bitrate: number | null; fps: number | null; is_favorite: boolean; is_public: boolean; notes: string;
  is_deleted: boolean; deleted_at: string | null; created_at: string; updated_at: string; tag_ids: string[];
  is_locked?: boolean; has_pin?: boolean; locked_effective?: boolean; pin_required?: boolean; pin_target?: PinTarget | null;
}
export interface PinTarget { id: string; kind: 'file' | 'folder' }
export interface Folder { id: string; parent_id: string | null; name: string; color: string; is_deleted: boolean; created_at: string; updated_at: string; deleted_at?: string | null; file_count?: number; is_locked?: boolean; has_pin?: boolean; locked_effective?: boolean; pin_required?: boolean; pin_target?: PinTarget | null }
export interface Tag { id: string; name: string; color: string }
export interface Album { id: string; title: string; description: string; cover_file_id: string | null; is_public: boolean; share_token: string; file_ids: string[]; created_at: string }
export interface Playlist { id: string; title: string; description: string; is_public: boolean; file_ids: string[]; created_at: string }
export interface ShareLink { id: string; file_id: string; token: string; is_active: boolean; allow_download: boolean; expires_at: string | null; view_count: number; download_count: number; created_at: string }
export interface Job {
  id: string; job_type: 'video_quality' | 'format_export' | 'zip_export' | 'video_custom' | 'video_edit' | 'slides_video'; saved_file_id?: string | null; options?: any; source_file_ids: string[]; target_format: string | null; target_quality: string | null;
  status: 'queued' | 'processing' | 'completed' | 'failed' | 'canceled'; progress: number; output_name: string | null; output_size_bytes: number | null;
  has_output: boolean; error_message: string | null; created_at: string; completed_at: string | null; rendition_id: string | null;
}
export interface Activity { id: string; action: string; target_type: string | null; target_id: string | null; target_name: string | null; details: any; created_at: string }

export interface Idea {
  id: string; title: string; content: string; color: string; category: string; tags: string[]; checklist: { id: string; text: string; done: boolean }[];
  attached_file_ids: string[]; is_pinned: boolean; is_archived: boolean; created_at: string; updated_at: string;
}
export interface StudioProjectMeta { id: string; kind: 'doc' | 'slides'; title: string; is_locked: boolean; created_at: string; updated_at: string; size_bytes?: number; slide_count?: number | null }
export interface StudioProject extends StudioProjectMeta { content_json: any }
