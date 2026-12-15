/**
 * Daftar kurasi awal ayat mutasyabihat lafzhi (lafaz mirip di tempat berbeda)
 * yang sering tertukar saat muraja'ah. Belum lengkap; dataset penuh direncanakan
 * dari sumber ilmiah (mis. kitab Mutasyabihat al-Qur'an) di fase berikutnya.
 */
export interface AyahRef {
  surah: number;
  ayah: number;
}

export interface MutasyabihGroup {
  id: string;
  note: string;
  refs: AyahRef[];
}

const r = (surah: number, ...ayat: number[]): AyahRef[] => ayat.map((ayah) => ({ surah, ayah }));

export const MUTASYABIHAT: MutasyabihGroup[] = [
  { id: "hari-pembalasan", note: "\"Wattaqu yauman la tajzi nafsun...\": urutan syafa'at dan 'adl tertukar", refs: [...r(2, 48), ...r(2, 123)] },
  { id: "adam-di-surga", note: "Perintah makan di surga: \"wa kula minha raghadan\" vs \"fa kula min haitsu syi'tuma\"", refs: [...r(2, 35), ...r(7, 19)] },
  { id: "firaun-menyiksa", note: "Kisah penyiksaan Fir'aun: \"yudzabbihuna\" vs \"yuqattiluna\" vs \"wa yudzabbihuna\"", refs: [...r(2, 49), ...r(7, 141), ...r(14, 6)] },
  { id: "masuk-negeri", note: "Perintah masuk negeri & ucapan \"hiththah\": susunan kalimat berbeda", refs: [...r(2, 58), ...r(7, 161)] },
  { id: "shabiin", note: "Urutan \"an-nashara wash-shabi'in\" dan i'rabnya berbeda", refs: [...r(2, 62), ...r(5, 69)] },
  { id: "unzila", note: "\"unzila ilaina\" (Al-Baqarah) vs \"unzila 'alaina\" (Ali 'Imran)", refs: [...r(2, 136), ...r(3, 84)] },
  { id: "makanan-haram", note: "Ayat makanan yang diharamkan di empat surah", refs: [...r(2, 173), ...r(5, 3), ...r(6, 145), ...r(16, 115)] },
  { id: "membunuh-anak", note: "\"nahnu narzuqukum wa iyyahum\" vs \"nahnu narzuquhum wa iyyakum\"", refs: [...r(6, 151), ...r(17, 31)] },
  { id: "asy-syuara-refrain", note: "Refrain \"inna fi dzalika la-ayah...\" berulang di akhir tiap kisah", refs: r(26, 8, 67, 103, 121, 139, 158, 174, 190) },
  { id: "al-qamar-yassarna", note: "\"wa laqad yassarnal qur'ana lidz-dzikri...\" berulang 4 kali", refs: r(54, 17, 22, 32, 40) },
  { id: "ar-rahman-refrain", note: "\"fa bi'ayyi ala'i rabbikuma tukadzdziban\" berulang 31 kali", refs: r(55, 13, 16, 18, 21, 23, 25, 28, 30, 32, 34, 36, 38, 40, 42, 45, 47, 49, 51, 53, 55, 57, 59, 61, 63, 65, 67, 69, 71, 73, 75, 77) },
  { id: "al-mursalat-refrain", note: "\"wailun yauma'idzin lil-mukadzdzibin\" berulang 10 kali", refs: r(77, 15, 19, 24, 28, 34, 37, 40, 45, 47, 49) },
  { id: "al-kafirun", note: "Ayat 3 dan 5 identik; ayat 2 dan 4 mirip", refs: r(109, 2, 3, 4, 5) },
  { id: "al-insyirah", note: "\"fa inna ma'al 'usri yusra\" diulang", refs: r(94, 5, 6) },
];

/** Grup mutasyabihat yang menyentuh rentang hafalan, beserta lokasi lain yang perlu diwaspadai. */
export function mutasyabihatFor(surah: number, ayahStart: number, ayahEnd: number) {
  return MUTASYABIHAT.flatMap((g) => {
    const inside = g.refs.filter((x) => x.surah === surah && x.ayah >= ayahStart && x.ayah <= ayahEnd);
    if (!inside.length) return [];
    const others = g.refs.filter((x) => !(x.surah === surah && x.ayah >= ayahStart && x.ayah <= ayahEnd));
    return [{ id: g.id, note: g.note, inside, others }];
  });
}
