/** A bundled PNG, as Metro resolves it: an asset id an `Image` takes as its `source`. */
declare module "*.png" {
  const asset: number;
  export default asset;
}
