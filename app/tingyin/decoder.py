"""Offline word/command decoding for Windows."""
import ctypes as ct
import json
import os
from pathlib import Path
from . import ROOT
class Decoder:
    def __init__(self):
        runtime = ROOT / "runtime"
        self.dll_path = os.add_dll_directory(str(runtime))
        self.lib = ct.CDLL(str(runtime / "libvosk.dll"))
        ptr, string, integer = ct.c_void_p, ct.c_char_p, ct.c_int
        signatures = {
            "set_log_level": (None, [integer]),
            "model_new": (ptr, [string]),
            "model_find_word": (integer, [ptr, string]),
            "recognizer_new_grm": (ptr, [ptr, ct.c_float, string]),
            "recognizer_set_words": (None, [ptr, integer]),
            "recognizer_accept_waveform": (integer, [ptr, string, integer]),
            "recognizer_final_result": (string, [ptr]),
            "recognizer_free": (None, [ptr]),
        }
        for name, (result, args) in signatures.items():
            func = getattr(self.lib, "vosk_" + name)
            func.restype, func.argtypes = result, args
            setattr(self, name, func)
        self.set_log_level(-1)

        self.lib.vosk_recognizer_new.restype=ptr
        self.lib.vosk_recognizer_new.argtypes=[ptr,ct.c_float]
        self.en=self.model_new(b'assets/en')
        if not self.en: raise RuntimeError('Offline model failed to load')
        self.words=json.loads((ROOT/'assets/words.json').read_text('utf8'))
        self.read_grammar=json.loads((ROOT/'assets/grammar-en.json').read_text('utf8'))
        self.grammar=self.read_grammar+['show','remember','not sure','forgot']

    def decode(self,pcm,grammar):
        rec=self.recognizer_new_grm(self.en,16000,json.dumps(grammar).encode()) if grammar else self.lib.vosk_recognizer_new(self.en,16000)
        if not rec:raise RuntimeError('decoder')
        try:
            self.recognizer_set_words(rec,1)
            raw=bytes(6400)+pcm+bytes(12800)
            if self.recognizer_accept_waveform(rec,raw,len(raw))<0:raise RuntimeError('decode')
            result=json.loads(self.recognizer_final_result(rec))
            parts=result.get('result',[])
            token=parts[0] if len(parts)==1 else dict(conf=min((p.get('conf',0) for p in parts),default=0))
            return result.get('text','').strip(),token.get('conf',0),token.get('end',0)-token.get('start',0)
        finally:self.recognizer_free(rec)

    def assess(self,pcm,word,read):
        # Self-assessment controls, especially "sure" in "not sure", can
        # displace short words during reading. They belong to recall only.
        grammar=list(self.read_grammar if read else self.grammar)
        if read and word not in grammar:grammar.append(word)
        heard,c,duration=self.decode(pcm,grammar)
        verified=False
        if heard=='mastered' and c>=.91 and duration>=.389:
            alt,score,_=self.decode(pcm,None)
            verified=alt=='mastered' and score>=.50
        # No pronunciation gate or target-conditioned second pass.
        return [heard,c,'',0,None,verified,False]
