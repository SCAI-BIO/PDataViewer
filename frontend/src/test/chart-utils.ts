export function getFormatter(option: unknown) {
  if (
    typeof option !== "object" ||
    option === null ||
    !("formatter" in option) ||
    typeof option.formatter !== "function"
  ) {
    throw new Error("Expected a callable chart formatter");
  }

  const formatter = option.formatter;

  return (params: unknown): unknown =>
    Reflect.apply(formatter, undefined, [params]);
}
