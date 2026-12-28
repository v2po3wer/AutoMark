"""Combine the frozen TrOCR Base image encoder and trained CTC name decoder.
Validate the exported model against the original feature and head pipeline.
"""
import argparse
import hashlib
import io
from pathlib import Path
import tempfile
import numpy as np
import onnx
from onnx import compose
import onnxruntime as rt
import torch
from torch import nn
from fusion import FusedHead
from local import local_model, strokes, LOCAL_SCALE
from prepare import ALPHABET
from provenance import load_projection, model_sources, read_selection
from vision import COLS, ROWS, backbone, pool
from features import SCALE


class Decode(nn.Module):
    def __init__(self, mean, weight, head, compact):
        super().__init__()
        self.register_buffer('mean',torch.from_numpy(mean[:,None,:]))
        self.register_buffer('weight',torch.from_numpy(weight))
        self.head = head
        self.local = local_model(compact)

    def forward(self, early, middle, late, pixels):
        x = torch.cat((early,middle,late),dim=0)[:,1:,:].reshape(3,ROWS,COLS,768)
        x = (x[:,0]+x[:,1]*2+x[:,2])*.25
        x = x - x.mean(dim=-1,keepdim=True)
        x = x / torch.sqrt((x*x).mean(dim=-1,keepdim=True)+1e-5)
        x = (x-self.mean) @ self.weight
        x = (x*SCALE).round().clamp(-127,127)/SCALE
        ink = (strokes(self.local, pixels)*LOCAL_SCALE).round().clamp(0,255)/LOCAL_SCALE
        return self.head(x.transpose(0,1).reshape(1,COLS,-1), ink)


def export(encoder, compact, trained, target):
    mean, weight, projection_sha = load_projection(Path('features'))
    compact_bytes = Path(compact).read_bytes()
    selection, trained_bytes = read_selection(trained, model_sources(compact_bytes, projection_sha))
    options = selection['options']
    if (options['scale'], options['local_scale'], options['alphabet']) != (SCALE, LOCAL_SCALE, ALPHABET):
        raise ValueError('Selected head uses incompatible input scaling or alphabet')
    if not 1 <= selection['epoch'] <= options['epochs']:
        raise ValueError('Invalid selected fusion epoch')
    head = FusedHead()
    head.load_state_dict(torch.load(io.BytesIO(trained_bytes), map_location='cpu',weights_only=True))
    head.eval()
    decoder = Decode(mean, weight, head, io.BytesIO(compact_bytes)).eval()
    base = backbone(encoder)
    opts = rt.SessionOptions()
    opts.intra_op_num_threads = 1
    opts.inter_op_num_threads = 1
    opts.log_severity_level = 3
    engine = rt.InferenceSession(base.SerializeToString(),opts,providers=['CPUExecutionProvider'])
    gen = np.random.default_rng(600)
    inputs = [gen.uniform(-1,1,size=(1,3,48,384)).astype('f') for _ in range(3)]
    inputs[1][:] = 1
    inputs[1][:,:,8:40,100:260] = -1
    activations = [engine.run(None,{'pixel_values':data}) for data in inputs]
    with torch.no_grad(), tempfile.TemporaryDirectory(dir=Path(target).parent) as d:
        path = str(Path(d)/'head.onnx')
        names = ['early','middle','late','pixels']
        torch.onnx.export(decoder, tuple(torch.from_numpy(a) for a in [*activations[0], inputs[0]]), path,
                          opset_version=11, dynamo=False, input_names=names, output_names=['logits'])
        output = onnx.load(path)
        # Opset 11 with no external data, sparse tensors, or custom domains.
        output.ir_version = base.ir_version
        model = compose.merge_models(base, output,
                    io_map=[(item.name,key) for item,key in zip(base.graph.output,names)],
                    prefix2='names/',name='AutoMark TrOCR Base handwritten names')
        # The local branch and vision transformer take the same tensor.
        if [x.name for x in model.graph.input] != ['pixel_values', 'names/pixels']:
            raise ValueError('Unexpected merged model inputs')
        for node in model.graph.node:
            for index, key in enumerate(node.input):
                if key=='names/pixels':
                    node.input[index]='pixel_values'
        del model.graph.input[1]
        model.producer_name='AutoMark'
        model.doc_string='Microsoft TrOCR Base vision encoder with a CTC name recognition head trained by AutoMark.'
        onnx.checker.check_model(model)
        candidate = Path(d) / 'candidate.onnx'
        onnx.save(model, candidate)
        cpu=rt.InferenceSession(str(candidate),opts,providers=['CPUExecutionProvider'])
        for data,acts in zip(inputs, activations):
            prep=(pool(acts)-decoder.mean.numpy()) @ decoder.weight.numpy()
            compressed=np.clip(np.round(SCALE*prep.transpose(1,0,2).reshape(1,COLS,-1)),-127,127)/SCALE
            local = strokes(decoder.local,torch.from_numpy(data)).numpy()
            ink = np.clip(np.round(local*LOCAL_SCALE),0,255)/LOCAL_SCALE
            expected=head(torch.from_numpy(compressed),torch.from_numpy(ink)).numpy()
            actual=cpu.run(None,{'pixel_values':data})[0]
            # Float reduction order near a half-integer can change the last
            # bit of a cached feature. Check both numeric and decoding parity.
            if (actual.shape != (1,48,30) or not np.isfinite(actual).all()
                    or not np.mean(np.abs(actual-expected)) < .015
                    or not np.mean(actual.argmax(-1)==expected.argmax(-1)) >= .95):
                raise ValueError('ONNX forward pass parity check failed')
        del cpu
        candidate.replace(target)
    print('ONNX forward pass verified',target,hashlib.sha256(Path(target).read_bytes()).hexdigest())


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('encoder')
    p.add_argument('compact')
    p.add_argument('weights')
    p.add_argument('target')
    args=p.parse_args()
    export(args.encoder,args.compact,args.weights,args.target)
