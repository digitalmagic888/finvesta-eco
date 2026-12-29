export function PnasSymbol() {
  return <><span aria-hidden="true">pNAS</span><span className="press-visually-hidden">P N A S</span></>;
}

export default function PnasWalletLimit() {
  return (
    <p>
      <strong>You cannot sell or transfer more than 1&nbsp;<PnasSymbol /> from a personal wallet in a single transaction.</strong>{" "}
      The same limit applies in every pool and on every exchange, including Finvesta. This is an indefinite security measure with no scheduled end date.{" "}
      <strong><PnasSymbol /> upkeep remains fully operational.</strong>
    </p>
  );
}
