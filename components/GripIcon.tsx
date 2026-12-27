/** 끌어서 옮기는 손잡이의 점 여섯 개 */
export default function GripIcon() {
  return (
    <svg aria-hidden width="14" height="20" viewBox="0 0 14 20" fill="currentColor">
      {[4, 10, 16].map((y) => [4, 10].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.6" />))}
    </svg>
  );
}
