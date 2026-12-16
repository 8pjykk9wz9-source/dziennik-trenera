// Adres i klucz publiczny bazy. Klucz publiczny może być jawny: dostępu pilnują logowanie i zasady w supabase/migrations.
// Puste wartości wyłączają logowanie, a aplikacja działa wtedy tylko na telefonie.
export const CLOUD = {
  url: import.meta.env.VITE_CLOUD_URL ?? 'https://wgrwkykzbaiptaasottw.supabase.co',
  key: import.meta.env.VITE_CLOUD_KEY ?? 'sb_publishable_i5DfdczJx9xcBkLTzrwNjQ_uquEFeY0',
}
