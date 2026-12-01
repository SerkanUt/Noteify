import os


def pick_device() -> str:
    forced = os.environ.get("DEVICE")
    if forced:
        return forced
    import torch

    if torch.cuda.is_available():
        return "cuda"
    return "cpu"


def has_cuda() -> bool:
    import torch

    return torch.cuda.is_available()
