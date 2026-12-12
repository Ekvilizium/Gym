import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { storageScope } from '../data/db';

function mediaFolder() {
  const directory = new Directory(Paths.document, `gym-photos-${storageScope() ?? 'guest'}`);
  directory.create({ idempotent: true, intermediates: true });
  return directory;
}

export const photoFile = (name: string) => new File(mediaFolder(), name);

export async function choosePhoto(camera: boolean) {
  if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) throw new Error('Camera permission');
  const result = camera ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'] }) : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'] });
  return result.assets?.[0];
}

export async function optimizePhoto(source: { uri: string; width: number; height: number }, photoId: string) {
  const make = async (max: number, name: string) => {
    const context = ImageManipulator.manipulate(source.uri);
    if (Math.max(source.width, source.height) > max) context.resize(source.height > source.width ? { height: max } : { width: max });
    const image = await context.renderAsync();
    const result = await image.saveAsync({ format: SaveFormat.JPEG, compress: .86 });
    const target = photoFile(name);
    if (target.exists) target.delete();
    new File(result.uri).move(target);
    return name;
  };
  const file = await make(1600, `${photoId}.jpg`);
  const thumbnail = await make(320, `${photoId}-thumb.jpg`);
  return { file, thumbnail };
}
