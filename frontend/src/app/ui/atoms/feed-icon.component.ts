import { Component, computed, input } from '@angular/core';
import {
  LucideBell,
  LucideBookmark,
  LucideBookOpen,
  LucideBriefcase,
  LucideCamera,
  LucideCode2,
  LucideCompass,
  LucideCpu,
  LucideFilm,
  LucideFlame,
  LucideFlaskConical,
  LucideFolder,
  LucideGamepad2,
  LucideGlobe,
  LucideGraduationCap,
  LucideHeadphones,
  LucideHeart,
  LucideLayers,
  LucideMic,
  LucideMusic,
  LucideNewspaper,
  LucidePalette,
  LucidePlane,
  LucideRocket,
  LucideRss,
  LucideShield,
  LucideShoppingBag,
  LucideSparkles,
  LucideStar,
  LucideTag,
  LucideTerminal,
  LucideTrophy,
  LucideTv,
  LucideUtensils,
  LucideVideo,
  LucideWrench,
} from '@lucide/angular';

export interface FeedIconOption {
  name: string;
  label: string;
  keywords: string;
}

export const FEED_ICON_CATALOG: FeedIconOption[] = [
  { name: 'layers', label: 'Layers', keywords: 'layers stack feed default' },
  { name: 'folder', label: 'Folder', keywords: 'folder pasta group collection' },
  { name: 'newspaper', label: 'News', keywords: 'newspaper news noticias jornal' },
  { name: 'rss', label: 'RSS', keywords: 'rss feed blog' },
  { name: 'film', label: 'Movies', keywords: 'film movie cinema filmes' },
  { name: 'tv', label: 'TV & Series', keywords: 'tv series shows streaming' },
  { name: 'video', label: 'Video', keywords: 'video youtube clips' },
  { name: 'music', label: 'Music', keywords: 'music musica audio' },
  { name: 'headphones', label: 'Podcasts', keywords: 'headphones podcast audio' },
  { name: 'mic', label: 'Talks', keywords: 'mic radio podcast entrevista' },
  { name: 'gamepad-2', label: 'Gaming', keywords: 'game jogos gaming console' },
  { name: 'book-open', label: 'Reading', keywords: 'book leitura livros manga' },
  { name: 'code-2', label: 'Code', keywords: 'code dev programming codigo' },
  { name: 'terminal', label: 'Terminal', keywords: 'terminal cli devops linux' },
  { name: 'cpu', label: 'Tech & AI', keywords: 'cpu ai hardware tech tecnologia' },
  { name: 'sparkles', label: 'Highlights', keywords: 'sparkles ai picks destaques' },
  { name: 'globe', label: 'World', keywords: 'globe world web internacional' },
  { name: 'compass', label: 'Explore', keywords: 'compass explore descobrir' },
  { name: 'flame', label: 'Trending', keywords: 'flame hot trending alta' },
  { name: 'bell', label: 'Alerts', keywords: 'bell notice alertas' },
  { name: 'bookmark', label: 'Saved', keywords: 'bookmark saved favoritos' },
  { name: 'heart', label: 'Favorites', keywords: 'heart love favoritos saude' },
  { name: 'star', label: 'Featured', keywords: 'star top estrela' },
  { name: 'rocket', label: 'Launches', keywords: 'rocket startup releases lancamentos' },
  { name: 'camera', label: 'Photo', keywords: 'camera photography design fotos' },
  { name: 'palette', label: 'Design', keywords: 'palette art design arte' },
  { name: 'briefcase', label: 'Business', keywords: 'briefcase work jobs vagas negocios' },
  { name: 'graduation-cap', label: 'Education', keywords: 'education study cursos academia' },
  { name: 'flask-conical', label: 'Science', keywords: 'science lab pesquisa ciencia' },
  { name: 'wrench', label: 'Tools', keywords: 'wrench tools changelogs engenharia' },
  { name: 'shield', label: 'Security', keywords: 'shield security cve seguranca' },
  { name: 'shopping-bag', label: 'Deals', keywords: 'shopping deals ofertas preco' },
  { name: 'utensils', label: 'Food', keywords: 'food cooking receitas culinaria' },
  { name: 'plane', label: 'Travel', keywords: 'plane travel viagem turismo' },
  { name: 'trophy', label: 'Sports', keywords: 'trophy sports esports campeonato' },
  { name: 'tag', label: 'Tags', keywords: 'tag label categoria' },
];

@Component({
  selector: 'app-feed-icon',
  standalone: true,
  imports: [
    LucideBell,
    LucideBookmark,
    LucideBookOpen,
    LucideBriefcase,
    LucideCamera,
    LucideCode2,
    LucideCompass,
    LucideCpu,
    LucideFilm,
    LucideFlame,
    LucideFlaskConical,
    LucideFolder,
    LucideGamepad2,
    LucideGlobe,
    LucideGraduationCap,
    LucideHeadphones,
    LucideHeart,
    LucideLayers,
    LucideMic,
    LucideMusic,
    LucideNewspaper,
    LucidePalette,
    LucidePlane,
    LucideRocket,
    LucideRss,
    LucideShield,
    LucideShoppingBag,
    LucideSparkles,
    LucideStar,
    LucideTag,
    LucideTerminal,
    LucideTrophy,
    LucideTv,
    LucideUtensils,
    LucideVideo,
    LucideWrench,
  ],
  template: `
    @switch (resolvedName()) {
      @case ('folder') { <svg lucideFolder [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('newspaper') { <svg lucideNewspaper [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('rss') { <svg lucideRss [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('film') { <svg lucideFilm [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('tv') { <svg lucideTv [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('video') { <svg lucideVideo [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('music') { <svg lucideMusic [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('headphones') { <svg lucideHeadphones [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('mic') { <svg lucideMic [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('gamepad-2') { <svg lucideGamepad2 [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('book-open') { <svg lucideBookOpen [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('code-2') { <svg lucideCode2 [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('terminal') { <svg lucideTerminal [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('cpu') { <svg lucideCpu [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('sparkles') { <svg lucideSparkles [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('globe') { <svg lucideGlobe [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('compass') { <svg lucideCompass [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('flame') { <svg lucideFlame [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('bell') { <svg lucideBell [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('bookmark') { <svg lucideBookmark [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('heart') { <svg lucideHeart [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('star') { <svg lucideStar [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('rocket') { <svg lucideRocket [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('camera') { <svg lucideCamera [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('palette') { <svg lucidePalette [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('briefcase') { <svg lucideBriefcase [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('graduation-cap') { <svg lucideGraduationCap [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('flask-conical') { <svg lucideFlaskConical [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('wrench') { <svg lucideWrench [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('shield') { <svg lucideShield [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('shopping-bag') { <svg lucideShoppingBag [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('utensils') { <svg lucideUtensils [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('plane') { <svg lucidePlane [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('trophy') { <svg lucideTrophy [class]="sizeClass()" aria-hidden="true"></svg> }
      @case ('tag') { <svg lucideTag [class]="sizeClass()" aria-hidden="true"></svg> }
      @default { <svg lucideLayers [class]="sizeClass()" aria-hidden="true"></svg> }
    }
  `,
})
export class FeedIconComponent {
  name = input<string | null | undefined>('layers');
  sizeClass = input<string>('w-5 h-5');

  resolvedName = computed(() => (this.name() || 'layers').trim().toLowerCase());
}
