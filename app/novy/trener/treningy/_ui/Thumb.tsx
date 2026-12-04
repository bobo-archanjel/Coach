import Image from "next/image";
import { XIcon } from "./icons";
import s from "./common.module.css";

/** Náhľad cviku (Free Exercise DB); bez obrázka ikona činky. */
export function Thumb({ src, size = 44 }: { src: string | null; size?: number }) {
  return (
    <span className={s.thumb} style={{ width: size, height: size }} aria-hidden="true">
      {src ? <Image src={src} alt="" width={size} height={size} className={s.thumbImg} /> : <XIcon name="dumbbell" size={Math.round(size * 0.45)} />}
    </span>
  );
}
