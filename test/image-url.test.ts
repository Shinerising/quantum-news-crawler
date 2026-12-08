import { describe, expect, it } from "vitest";
import { resolveImageUrl } from "../src/image-url";

const BRAVE_THUMBNAIL = "https://imgs.search.brave.com/sqnV2c63pTF9TouiWqTdobtHWuZQGnRj2awDhvPuYjI/rs:fit:200:200:1:0/g:ce/aHR0cHM6Ly9uLnNp/bmFpbWcuY24vc3Bp/ZGVyMjAyNjEyMDcv/MTk5L3cxMDgwaDcx/OS8yMDI2MTIwNy84/MWQxLWNlOGQ2Mzk0/YmI4YzgyOTZmMDIx/NmMwMTg2NzFmZGIy/LmpwZw";

describe("resolveImageUrl", () => {
  it("decodes a Brave thumbnail into the original image URL", () => {
    expect(resolveImageUrl(BRAVE_THUMBNAIL)).toBe(
      "https://n.sinaimg.cn/spider20261207/199/w1080h719/20261207/81d1-ce8d6394bb8c8296f0216c018671fdb2.jpg",
    );
  });

  it("decodes query strings and a publisher origin glued in front of the image", () => {
    expect(resolveImageUrl(
      "https://imgs.search.brave.com/lGb10GOW6_ktKfFILe_3BxtzGzubRRwHFORZ5yzQMUM/rs:fit:200:200:1:0/g:ce/aHR0cHM6Ly9tbXgu/cHJuYXNpYS5jb20v/bWVkaWEvTVMyMDQ5/NjE2L2Fkb2Jlc3Rv/Y2tfMTE3MzkyMDI3/My5qcGc_aWQ9T0Ez/MTE5NzExJnA9bWVk/aXVtNjAw",
    )).toBe("https://mmx.prnasia.com/media/MS2049616/adobestock_1173920273.jpg?id=OA3119711&p=medium600");
    expect(resolveImageUrl(
      "https://imgs.search.brave.com/tkbU20tdBkvR2GB2dbKd6c9Sf8VOT2-DpG7YUa1YpSs/rs:fit:200:200:1:0/g:ce/aHR0cHM6Ly93d3cu/d2VueHVlY2l0eS5j/b21odHRwczovL2Nk/bi53ZW54dWVjaXR5/Lm5ldC9kYXRhL25l/d3MvNDA4MjVjOWQw/YjQ4N2U0ZmFjYmU2/ZjVmOGZhODE3ZWNh/NzZiZTlhNWU1MjFl/NjAwNjc3ZjZlY2Rk/MDkzMzY3Zi5qcGc",
    )).toBe("https://cdn.wenxuecity.net/data/news/40825c9d0b487e4facbe6f5f8fa817eca76be9a5e521e600677f6ecdd093367f.jpg");
  });

  it("leaves ordinary image URLs unchanged", () => {
    expect(resolveImageUrl(" https://img.example/t.jpg ")).toBe("https://img.example/t.jpg");
  });

  it("keeps the proxy URL when the payload is not an image address", () => {
    const payload = btoa("javascript:alert(1)").replace(/=+$/g, "");
    const proxy = `https://imgs.search.brave.com/signature/rs:fit:200:200:1:0/g:ce/${payload}`;
    expect(resolveImageUrl(proxy)).toBe(proxy);
  });
});
