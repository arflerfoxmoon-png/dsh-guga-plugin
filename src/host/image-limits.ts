// DSH 0.2 reads maxBytes; 0.3 separates the hard limit and preferred size.
export function imageLimits(bytes: number) {
  return { maxBytes: bytes, maxImageBytes: bytes, imageTargetBytes: bytes }
}
