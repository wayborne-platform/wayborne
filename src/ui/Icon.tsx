import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import type { ComponentProps } from "react";
import { withUniwind } from "uniwind";

/**
 * A MaterialCommunityIcons glyph styled by class: a `text-icon-*` class sets its size and a colour
 * class such as `text-primary` sets its colour, for example
 * `<Icon name="map" className="text-icon-lg text-primary" />`.
 */
export const Icon = withUniwind(MaterialCommunityIcons);

/** Every glyph name `Icon` accepts. */
export type IconName = ComponentProps<typeof MaterialCommunityIcons>["name"];
