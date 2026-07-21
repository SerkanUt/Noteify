import os
import sys
import tempfile

from app.core.celery_app import celery_app
from app.services.storage import download_file, upload_file, generate_presigned_url

tmp_dir = tempfile.gettempdir()

def _load_basic_pitch():
    if sys.platform == "darwin":
        import basic_pitch
        from basic_pitch import FilenameSuffix, build_icassp_2022_model_path

        basic_pitch.TF_PRESENT = False
        model_path = build_icassp_2022_model_path(FilenameSuffix.coreml)
        basic_pitch.ICASSP_2022_MODEL_PATH = model_path

    from basic_pitch import ICASSP_2022_MODEL_PATH
    from basic_pitch.inference import Model, predict

    if sys.platform == "darwin":
        return predict, Model(ICASSP_2022_MODEL_PATH)

    return predict, ICASSP_2022_MODEL_PATH

@celery_app.task(bind=True, name="convert_midi")
def convert_midi(self, job_id, s3_key, filename):
    import music21.converter
    import music21.chord
    midi_path = os.path.join(tmp_dir, f"{job_id}_{filename}")
    download_file(s3_key, midi_path)

    self.update_state(state="PROGRESS", meta={"step": "Converting to sheet music...", "pct": 50})
    xml_path = os.path.join(tmp_dir, f"{job_id}.xml")
    score = music21.converter.parse(midi_path)
    score.write("musicxml", fp=xml_path)


    self.update_state(state="PROGRESS", meta={"step": "Uploading results...", "pct": 90})
    midi_key = f"jobs/{job_id}/output/output.mid"
    xml_key = f"jobs/{job_id}/output/output.xml"
    upload_file(midi_path, midi_key)
    upload_file(xml_path, xml_key)  

    for path in [midi_path, xml_path]:
        os.unlink(path)

    return {
        "midi_url": generate_presigned_url(midi_key),
        "xml_url": generate_presigned_url(xml_key),
    }


@celery_app.task(bind=True, name="transcribe_audio")
def transcribe_audio(self, job_id: str, s3_audio_key: str, filename: str):
    from piano_transcription_inference import PianoTranscription, sample_rate, load_audio
    import music21.converter
    import pretty_midi


    audio_path = os.path.join(tmp_dir, f"{job_id}_{filename}")
    midi_path  = os.path.join(tmp_dir, f"{job_id}.mid")
    xml_path   = os.path.join(tmp_dir, f"{job_id}.musicxml")


    self.update_state(state="PROGRESS", meta={"step": "Downloading audio...", "pct": 10})
    download_file(s3_audio_key, audio_path)


    self.update_state(state="PROGRESS", meta={"step": "Transcribing audio...", "pct": 25})
    audio, _ = load_audio(audio_path, sr=sample_rate, mono=True)

    self.update_state(state="PROGRESS", meta={"step": "Transcribing piano...", "pct": 40})
    transcriptor = PianoTranscription(device='cpu')
    transcriptor.transcribe(audio, midi_path)

    self.update_state(state="PROGRESS", meta={"step": "Converting to sheet music...", "pct": 75})
    pm = pretty_midi.PrettyMIDI(midi_path)

    for instrument in pm.instruments:
        for note in instrument.notes:
            note.start = round(note.start * 8) / 8
            note.end = round(note.end * 8) / 8
            if note.end <= note.start:
                note.end = note.start + 0.125

    clean_midi_path = os.path.join(tmp_dir, f"{job_id}_clean.mid")
    pm.write(clean_midi_path)

    score = music21.converter.parse(clean_midi_path)

    treble_part = music21.stream.Part()
    bass_part = music21.stream.Part()

    treble_part.insert(0, music21.instrument.Piano())
    bass_part.insert(0, music21.instrument.Piano())

    treble_part.insert(0, music21.clef.TrebleClef())
    bass_part.insert(0, music21.clef.BassClef())
    for element in score.flatten().notes:
        if hasattr(element, 'pitch'):
            if element.pitch.midi >= 60:
                treble_part.append(element)
            else:
                bass_part.append(element)
        else:
            treble_notes = [n for n in element.notes if n.pitch.midi >= 60]
            bass_notes   = [n for n in element.notes if n.pitch.midi < 60]
            if treble_notes:
                treble_part.append(music21.chord.Chord(treble_notes))
            if bass_notes:
                bass_part.append(music21.chord.Chord(bass_notes))

    grand_staff = music21.stream.Score()
    grand_staff.insert(0, treble_part)
    grand_staff.insert(0, bass_part)

    grand_staff.write("musicxml", fp=xml_path)
    os.unlink(clean_midi_path) 
    
    self.update_state(state="PROGRESS", meta={"step": "Uploading results...", "pct": 90})
    midi_key = f"jobs/{job_id}/output/output.mid"
    xml_key  = f"jobs/{job_id}/output/output.xml"
    upload_file(midi_path, midi_key)
    upload_file(xml_path, xml_key)

    for path in [audio_path, midi_path, xml_path]:
        os.unlink(path)

    return {
        "midi_url":     generate_presigned_url(midi_key),
        "xml_url": generate_presigned_url(xml_key),
    }