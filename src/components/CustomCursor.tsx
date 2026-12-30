import React from "react";

/**
 * The custom cursor and particle trail were removed from the production UI.
 * Native pointers avoid per-mousemove React updates and preserve accessible,
 * predictable pointer behaviour across desktop and touch devices.
 */
export function CustomCursor() {
  return null;
}

export default CustomCursor;
