//! C interface to lamelle-jxr for `src/jxr.ts`.
use lamelle_jxr::{ColorSpace, DecodeOptions, Decoder, PixelFormat, read_header};
use std::cell::RefCell;

thread_local!(static DECODER: RefCell<Decoder> = RefCell::default());

/// `n` bytes, aligned for 16-bit samples.
#[unsafe(no_mangle)]
pub extern "C" fn alloc(n: usize) -> *mut u16 {
    Box::into_raw(vec![0u16; n.div_ceil(2)].into_boxed_slice()).cast()
}

/// # Safety
/// `p` came from `alloc(n)` or, with its size in bytes, from `decode`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn dealloc(p: *mut u16, n: usize) {
    drop(unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(p, n.div_ceil(2))) });
}

/// The pixels, gray or BGR, of the `n` bytes at `p`; null when they are damaged
/// or not an image of this size, `channels` and `bits`.
///
/// # Safety
/// `p` holds `n` bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn decode(
    p: *const u8,
    n: usize,
    width: u32,
    height: u32,
    channels: usize,
    bits: u8,
) -> *mut u16 {
    let data = unsafe { std::slice::from_raw_parts(p, n) };
    pixels(data, width, height, channels, bits)
        .map_or(std::ptr::null_mut(), |v| Box::into_raw(v.into_boxed_slice()).cast())
}

fn pixels(data: &[u8], width: u32, height: u32, channels: usize, bits: u8) -> Option<Vec<u16>> {
    let header = read_header(data).ok()?;
    let (color, format) = match channels {
        1 => (ColorSpace::Gray, PixelFormat::Gray),
        3 => (ColorSpace::Rgb, PixelFormat::Bgr),
        _ => return None,
    };
    if (header.width, header.height, header.color, header.bits_per_sample)
        != (width, height, color, bits)
    {
        return None;
    }
    let options = DecodeOptions { format, ..Default::default() };
    let stride = width as usize * channels;
    let samples = stride.checked_mul(height as usize)?;
    DECODER.with_borrow_mut(|decoder| {
        if bits == 16 {
            let mut out = vec![0u16; samples];
            decoder.decode_into_u16(data, &options, &mut out, stride).ok()?;
            return Some(out);
        }
        let mut out = vec![0u16; samples.div_ceil(2)];
        let bytes = unsafe { std::slice::from_raw_parts_mut(out.as_mut_ptr().cast(), samples) };
        decoder.decode_into(data, &options, bytes, stride).ok()?;
        Some(out)
    })
}
