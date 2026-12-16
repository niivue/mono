import { getDecoder } from '@niivue/geotiff-rs'
import { registry } from '@niivue/zarrita-rs/inline'

// Visible Human bricks transpose CZYX to ZYXC, then combine Z and Y into JPEG rows.
const brick = [3, 64, 64, 64]
const frame = [4096, 64, 3]

if (!registry.has('reshape'))
  registry.set('reshape', async () => ({
    fromConfig(config, meta) {
      if (
        String(meta.shape) !== String(brick) ||
        JSON.stringify(config.shape) !== '[[0,1],[2],[3]]'
      )
        throw new Error('Unsupported RGB brick reshape')
      return {
        kind: 'array_to_array',
        getEncodedMeta: (m) => ({ ...m, shape: frame }),
        decode: ({ data }) => ({
          data,
          shape: brick,
          stride: [1, 64 * 64 * 3, 64 * 3, 3],
        }),
      }
    },
  }))

if (!registry.has('jpeg'))
  registry.set('jpeg', async () => {
    const decoder = await getDecoder(7, {
      tileWidth: frame[1],
      tileHeight: frame[0],
      bitsPerSample: [8, 8, 8],
      samplesPerPixel: 3,
      planarConfiguration: 1,
      predictor: 1,
    })
    return {
      fromConfig(config, meta) {
        if (
          meta.dataType !== 'uint8' ||
          String(meta.shape) !== String(frame) ||
          config.encoded_color_space !== 'ycbcr' ||
          JSON.stringify(config.subsampling) !== '[[1,1],[1,1],[1,1]]'
        )
          throw new Error('Unsupported RGB JPEG brick')
        return {
          kind: 'array_to_bytes',
          async decode(bytes) {
            const data = new Uint8Array(
              await decoder.decode(bytes.slice().buffer),
            )
            if (data.length !== frame[0] * frame[1] * 3)
              throw new Error('Unexpected RGB JPEG size')
            return { data, shape: frame, stride: [frame[1] * 3, 3, 1] }
          },
        }
      },
    }
  })
