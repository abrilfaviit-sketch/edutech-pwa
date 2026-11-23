import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://fbtwlztrdblrmobrqbmq.supabase.co';
const supabaseAnonKey = 'sb_publishable_djNLzXCsJZuNNqg8O8of9Q_znyigCzF';

export const supabase = createClient(supabaseUrl, supabaseAnonKey);