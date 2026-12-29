import { lookOf } from "../lib/look";
import { IconTile } from "../ui";

export function ProviderMark({ providerId, size = "md" }: { providerId: string; size?: "sm" | "md" }) {
  const look = lookOf(providerId);
  return <IconTile icon={look.icon} tint={look.tint} size={size} />;
}
