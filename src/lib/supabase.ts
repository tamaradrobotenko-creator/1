import { createClient } from '@supabase/supabase-js';

export const SUPABASE_MEDIA_BUCKET = 'jewelry-media';

const DEFAULT_SUPABASE_URL = 'https://ncyzgmbaezrappouonym.supabase.co';
const rawSupabaseUrl = String(import.meta.env.VITE_SUPABASE_URL || '').trim();
const isBareSupabaseRoot =
  !rawSupabaseUrl || /^https?:\/\/(www\.)?supabase\.co\/?$/i.test(rawSupabaseUrl);

export const SUPABASE_URL = isBareSupabaseRoot
  ? DEFAULT_SUPABASE_URL
  : rawSupabaseUrl;

export const supabase = createClient(
  SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY
);
