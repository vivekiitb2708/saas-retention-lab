"""Optional local demonstration. Run training first; never use for real decisions."""
from pathlib import Path
import numpy as np
import joblib
import streamlit as st
st.set_page_config(page_title='Synthetic Fraud Lab')
st.title('Synthetic Fraud Lab')
st.warning('Learning demo trained on simulated data. Not suitable for real transactions or financial decisions.')
p=Path(__file__).resolve().parent/'artifacts'/'model.joblib'
if not p.exists():
    st.info('Run python train.py in the project folder first.');st.stop()
@st.cache_resource
def load_model(path,modified):
    return joblib.load(path) # Load only your own locally generated artifact.
bundle=load_model(str(p),p.stat().st_mtime)
with st.form('transaction'):
    amount=st.number_input('Transaction amount (illustrative USD)',1.,15000.,75.)
    hour=st.slider('Hour of day',0,23,12)
    distance=st.number_input('Distance from usual location (km)',0.,2000.,20.)
    velocity=st.number_input('Prior transactions within one hour',0,50,1)
    new=st.checkbox('New device')
    age=st.number_input('Account age (days)',1.,3000.,365.)
    submitted=st.form_submit_button('Score simulated example')
if submitted:
    x=np.array([[np.log1p(amount),hour,distance,velocity,int(new),age]])
    score=bundle['model'].predict_proba(x)[0,1]
    st.metric('Uncalibrated model score',f'{score:.3f}')
    st.write(f"Validation-selected threshold: {bundle['threshold']:.3f}")
    st.write('Demo outcome: '+('flag for review' if score>=bundle['threshold'] else 'no alert'))
    st.caption('This output is not a real-world fraud probability. Input features are shown for transparency, not as causal explanations.')
