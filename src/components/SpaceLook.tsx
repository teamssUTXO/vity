import {
  BookOpen,
  Briefcase,
  Camera,
  Code,
  Coffee,
  Dumbbell,
  FlaskConical,
  Folder,
  Gamepad2,
  GraduationCap,
  Hash,
  Heart,
  House,
  Lightbulb,
  Music,
  Palette,
  Plane,
  Rocket,
  ShoppingCart,
  Sprout,
  Star,
  Target,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { useI18n } from "../i18n";
import { useBump } from "../lib/data";
import { notes, type Space } from "../lib/notes";
import { COLORS, TINT } from "../lib/sessions";

/** The icons a space can take, by the name kept in the database. */
const ICONS: Record<string, LucideIcon> = {
  hash: Hash,
  folder: Folder,
  briefcase: Briefcase,
  "book-open": BookOpen,
  "graduation-cap": GraduationCap,
  code: Code,
  lightbulb: Lightbulb,
  rocket: Rocket,
  target: Target,
  star: Star,
  heart: Heart,
  house: House,
  users: Users,
  dumbbell: Dumbbell,
  sprout: Sprout,
  music: Music,
  palette: Palette,
  camera: Camera,
  plane: Plane,
  wallet: Wallet,
  "shopping-cart": ShoppingCart,
  coffee: Coffee,
  "gamepad-2": Gamepad2,
  "flask-conical": FlaskConical,
};

/** A space's icon in its colour; a hash when it has none (or one this build lacks). */
export function SpaceIcon({ space, className = "" }: { space: Pick<Space, "icon" | "color">; className?: string }) {
  const Icon = (space.icon && ICONS[space.icon]) || Hash;
  return <Icon aria-hidden className={className} style={{ color: TINT[space.color ?? "gray"].ink }} />;
}

/** Colour and icon of a space, applied as they are picked. */
export function SpaceLookPanel({ space }: { space: Space }) {
  const { t } = useI18n();
  const bump = useBump();
  const tint = TINT[space.color ?? "gray"];
  const current = space.icon && ICONS[space.icon] ? space.icon : "hash";
  return (
    <div className="flex w-[236px] flex-col gap-3 p-3" data-space-look={space.id}>
      <div className="flex flex-col gap-1.5">
        <span className="text-[12px] font-medium text-muted">{t("space.color")}</span>
        <div role="radiogroup" aria-label={t("space.color")} className="flex flex-wrap gap-1.5">
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={space.color === c}
              aria-label={t(`color.${c}`)}
              title={t(`color.${c}`)}
              data-space-color={c}
              onClick={async () => {
                await notes.setSpaceColor(space.id, c);
                bump();
              }}
              className={`grid size-5 place-items-center rounded-full transition-shadow ${
                space.color === c
                  ? "shadow-[0_0_0_2px_#fff,0_0_0_3.5px_currentColor]"
                  : "hover:shadow-[0_0_0_2px_#fff,0_0_0_3.5px_var(--color-line-strong)]"
              }`}
              style={{ background: TINT[c].bg, color: TINT[c].ink }}
            >
              <span className="size-2 rounded-full" style={{ background: TINT[c].ink }} />
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-[12px] font-medium text-muted">{t("space.icon")}</span>
        <div role="radiogroup" aria-label={t("space.icon")} className="grid grid-cols-6 gap-1.5">
          {Object.entries(ICONS).map(([name, Icon]) => {
            const on = current === name;
            return (
              <button
                key={name}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={name}
                title={name}
                data-space-icon={name}
                onClick={async () => {
                  await notes.setSpaceIcon(space.id, name === "hash" ? null : name);
                  bump();
                }}
                className={`grid size-7 place-items-center rounded-md transition-colors ${
                  on ? "shadow-[inset_0_0_0_1.5px_currentColor]" : "text-muted hover:bg-soft hover:text-ink"
                }`}
                style={on ? { color: tint.ink } : undefined}
              >
                <Icon aria-hidden className="size-[15px]" />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
