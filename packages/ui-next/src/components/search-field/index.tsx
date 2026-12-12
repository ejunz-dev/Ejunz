import "../../share/styles";
import { forwardRef, type ForwardRefExoticComponent, type RefAttributes } from "react";

import { Symbol } from "../symbol";
import { Input, type InputProps } from "../input";

export type SearchFieldProps = Omit<InputProps, "type">;

const magnifier = <Symbol name="history:search-outline-16" size={16} />;

/** An `Input` for searching: a magnifier icon, a "Search" placeholder and, once it has text, a button that clears it. */
export const SearchField: ForwardRefExoticComponent<SearchFieldProps & RefAttributes<HTMLInputElement>> = /* @__PURE__ */ forwardRef<
  HTMLInputElement,
  SearchFieldProps
>(function SearchField({ icon = magnifier, placeholder = "Search", ...props }, ref) {
  return <Input ref={ref} type="search" icon={icon} placeholder={placeholder} {...props} />;
});
