import { QuranTextService } from './qurantext.service';

let edition: QuranTextService | undefined;

export async function resolveMadinaLayout(): Promise<QuranTextService> {
  if (edition) return edition;
  const [corpus, layout] = await Promise.all([
    import('./madina/corpus.json'),
    import('./madina/v4.json'),
  ]);
  edition = new QuranTextService(corpus.default, layout.default);
  return edition;
}
