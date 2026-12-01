import argparse
import os
import sys
import warnings

import torch

BACKEND = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
M2S_DIR = os.path.join(BACKEND, "third_party", "MIDI2ScoreTransformer", "midi2scoretransformer")
CKPT = os.path.join(BACKEND, "models", "MIDI2ScoreTF.ckpt")
CHUNK, OVERLAP = 512, 64


def load_model(device):
    from models.roformer import Roformer

    ck = torch.load(CKPT, map_location=device, weights_only=False)
    hp = ck["hyper_parameters"]
    model = Roformer(hp["enc_configuration"], hp["dec_configuration"], hyperparameters=hp["hyperparameters"])
    model.load_state_dict(ck["state_dict"], strict=True)
    return model.eval().to(device)


@torch.no_grad()
def generate(model, x, device):
    x = {k: v.unsqueeze(0).to(device) for k, v in x.items()}
    n = x["pitch"].shape[1]
    y_full = None
    for i in range(0, max(n - OVERLAP, 1), CHUNK - OVERLAP):
        x_chunk = {k: v[:, i:i + CHUNK] for k, v in x.items()}
        if y_full is None:
            y_hat = model.generate(x=x_chunk, top_k=1, max_length=CHUNK, kv_cache=True)
        else:
            y_prev = {k: (v[:, -OVERLAP:] if k != "pad" else v[:, -OVERLAP:, 0]) for k, v in y_full.items()}
            with torch.autocast(device_type=device):
                y_hat = model.generate(x=x_chunk, y=y_prev, top_k=1, max_length=CHUNK, kv_cache=True)
            y_hat = {k: v[:, OVERLAP:] for k, v in y_hat.items()}
        y_full = y_hat if y_full is None else {k: torch.cat([y_full[k], y_hat[k]], dim=1) for k in y_full}
        print(f"[m2st] {min(n, i + CHUNK)}/{n} notes", flush=True)
    return {k: v[0].cpu() for k, v in y_full.items()}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("input")
    ap.add_argument("output")
    ap.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    args = ap.parse_args()

    sys.path[:0] = [M2S_DIR, os.path.join(M2S_DIR, "models")]
    from score_utils import postprocess_score
    from tokenizer import MultistreamTokenizer

    model = load_model(args.device)
    x = MultistreamTokenizer.tokenize_midi(args.input)
    y = generate(model, x, args.device)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        score = postprocess_score(MultistreamTokenizer.detokenize_mxl(y), inPlace=True)
        score.write("musicxml", fp=args.output)
    print(f"[m2st] wrote {args.output}")


if __name__ == "__main__":
    main()
