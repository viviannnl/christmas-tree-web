import { Composition } from "remotion";
import { TreeFilm } from "./TreeFilm";

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="TreeFilm"
        component={TreeFilm}
        durationInFrames={660}
        fps={30}
        width={1920}
        height={1080}
      />
    </>
  );
};
