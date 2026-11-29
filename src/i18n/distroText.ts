import type { DistroEntry } from "../runtime/distros";
import type { TFunction } from "./translate";

/**
 * Built-in distro descriptions are plugin copy and follow the interface
 * language; a custom distro's description is user data and stays as typed.
 */
export function distroDescription(distro: DistroEntry, t: TFunction): string | undefined {
  if (distro.builtin) {
    if (distro.id === "alpine") return t("distro.alpine.description");
    if (distro.id === "none") return t("distro.none.description");
  }
  return distro.description;
}
