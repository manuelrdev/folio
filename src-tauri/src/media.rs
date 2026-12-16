//! Local audio server for Linux.
//!
//! WebKitGTK's media pipeline (GStreamer) can't read from Tauri's `asset://` scheme
//! (every codec fails with MEDIA_ERR_SRC_NOT_SUPPORTED), so on Linux audiobooks are
//! streamed over plain HTTP from 127.0.0.1 instead, with byte ranges for seeking.
//!
//! Only loopback is bound, every URL carries a random per-launch secret, and only
//! audio files are served.

use std::fs::File;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::net::{TcpListener, TcpStream};
use std::path::Path;
use std::sync::OnceLock;

static BASE: OnceLock<Option<String>> = OnceLock::new();

const AUDIO: &[(&str, &str)] = &[
    ("m4b", "audio/mp4"),
    ("m4a", "audio/mp4"),
    ("mp4", "audio/mp4"),
    ("aac", "audio/aac"),
    ("mp3", "audio/mpeg"),
    ("ogg", "audio/ogg"),
    ("oga", "audio/ogg"),
    ("opus", "audio/ogg"),
    ("flac", "audio/flac"),
    ("wav", "audio/wav"),
];

/// `http://127.0.0.1:<port>/<secret>`, starting the server on first use.
pub fn base_url() -> Option<String> {
    BASE.get_or_init(|| {
        let listener = TcpListener::bind("127.0.0.1:0").ok()?;
        let port = listener.local_addr().ok()?.port();
        let secret = uuid::Uuid::new_v4().simple().to_string();
        let prefix = format!("/{secret}");
        std::thread::Builder::new()
            .name("folio-media".into())
            .spawn(move || {
                for stream in listener.incoming().flatten() {
                    let prefix = prefix.clone();
                    std::thread::spawn(move || {
                        let _ = serve(stream, &prefix);
                    });
                }
            })
            .ok()?;
        Some(format!("http://127.0.0.1:{port}/{secret}"))
    })
    .clone()
}

fn mime(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    AUDIO.iter().find(|(e, _)| *e == ext).map(|(_, m)| *m)
}

fn percent_decode(s: &str) -> Option<String> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            let hex = std::str::from_utf8(b.get(i + 1..i + 3)?).ok()?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// `bytes=a-b`, `bytes=a-` or `bytes=-n` → inclusive (start, end)
fn parse_range(value: &str, len: u64) -> Option<(u64, u64)> {
    let spec = value.trim().strip_prefix("bytes=")?.split(',').next()?.trim();
    let (a, b) = spec.split_once('-')?;
    let (start, end) = if a.is_empty() {
        let n: u64 = b.parse().ok()?;
        (len.saturating_sub(n), len.checked_sub(1)?)
    } else {
        let start: u64 = a.parse().ok()?;
        let end = if b.is_empty() { len.checked_sub(1)? } else { b.parse::<u64>().ok()?.min(len.checked_sub(1)?) };
        (start, end)
    };
    (start <= end && end < len).then_some((start, end))
}

fn status(stream: &mut TcpStream, code: &str) -> std::io::Result<()> {
    write!(stream, "HTTP/1.1 {code}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
}

fn serve(mut stream: TcpStream, prefix: &str) -> std::io::Result<()> {
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut line = String::new();
    reader.read_line(&mut line)?;
    let mut parts = line.split_whitespace();
    let (method, target) = (parts.next().unwrap_or(""), parts.next().unwrap_or(""));
    let mut range = None;
    loop {
        let mut h = String::new();
        if reader.read_line(&mut h)? == 0 || h.trim().is_empty() {
            break;
        }
        if let Some((k, v)) = h.split_once(':') {
            if k.eq_ignore_ascii_case("range") {
                range = Some(v.trim().to_string());
            }
        }
    }
    if method != "GET" && method != "HEAD" {
        return status(&mut stream, "405 Method Not Allowed");
    }
    let Some(path) = target.strip_prefix(prefix).and_then(percent_decode) else {
        return status(&mut stream, "404 Not Found");
    };
    let path = Path::new(&path);
    if !path.is_absolute() {
        return status(&mut stream, "404 Not Found");
    }
    let (Some(mime), Ok(mut file)) = (mime(path), File::open(path)) else {
        return status(&mut stream, "404 Not Found");
    };
    let len = file.metadata()?.len();
    let (code, start, end) = match range.as_deref() {
        Some(r) => match parse_range(r, len) {
            Some((s, e)) => ("206 Partial Content", s, e),
            None => {
                return write!(stream, "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */{len}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
            }
        },
        None => ("200 OK", 0, len.saturating_sub(1)),
    };
    let count = if len == 0 { 0 } else { end - start + 1 };
    let mut head = format!(
        "HTTP/1.1 {code}\r\nContent-Type: {mime}\r\nContent-Length: {count}\r\nAccept-Ranges: bytes\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n"
    );
    if code.starts_with("206") {
        head += &format!("Content-Range: bytes {start}-{end}/{len}\r\n");
    }
    stream.write_all(head.as_bytes())?;
    stream.write_all(b"\r\n")?;
    if method == "HEAD" || count == 0 {
        return Ok(());
    }
    file.seek(SeekFrom::Start(start))?;
    // the player closes connections it no longer needs (seeks); that error is expected
    let _ = std::io::copy(&mut file.take(count), &mut stream);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ranges() {
        assert_eq!(parse_range("bytes=0-", 100), Some((0, 99)));
        assert_eq!(parse_range("bytes=10-19", 100), Some((10, 19)));
        assert_eq!(parse_range("bytes=90-500", 100), Some((90, 99)));
        assert_eq!(parse_range("bytes=-10", 100), Some((90, 99)));
        assert_eq!(parse_range("bytes=100-", 100), None);
        assert_eq!(parse_range("bytes=0-", 0), None);
    }

    #[test]
    fn serves_ranges_and_rejects_others() {
        let dir = std::env::temp_dir().join(format!("folio-media-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let audio = dir.join("a b ü.mp3");
        std::fs::write(&audio, (0u8..200).collect::<Vec<_>>()).unwrap();
        std::fs::write(dir.join("secret.txt"), "no").unwrap();
        let base = base_url().unwrap();
        let (host, rest) = base.strip_prefix("http://").unwrap().split_once('/').unwrap();
        let enc = |p: &Path| -> String {
            p.to_str().unwrap().bytes().map(|b| if b.is_ascii_alphanumeric() || b"/-_.".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
        };
        let get = |path: String, extra: &str| {
            let mut s = TcpStream::connect(host).unwrap();
            write!(s, "GET {path} HTTP/1.1\r\nHost: x\r\n{extra}\r\n").unwrap();
            let mut out = Vec::new();
            s.read_to_end(&mut out).unwrap();
            out
        };
        let r = get(format!("/{rest}{}", enc(&audio)), "Range: bytes=10-19\r\n");
        let text = String::from_utf8_lossy(&r);
        assert!(text.starts_with("HTTP/1.1 206"), "{text}");
        assert!(text.contains("Content-Range: bytes 10-19/200"));
        assert_eq!(&r[r.len() - 10..], &(10u8..20).collect::<Vec<_>>()[..]);
        // non-audio files and wrong secrets are refused
        assert!(String::from_utf8_lossy(&get(format!("/{rest}{}", enc(&dir.join("secret.txt"))), "")).starts_with("HTTP/1.1 404"));
        assert!(String::from_utf8_lossy(&get(format!("/wrong{}", enc(&audio)), "")).starts_with("HTTP/1.1 404"));
        std::fs::remove_dir_all(dir).ok();
    }
}
